import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useAppContext } from '../../../context/AppContext';
import { getToken } from '../../../services/token.js';
import { agentEventReducer, INITIAL_AGENT_EVENTS } from '../agent/eventReducer.js';
import {
  selectActivities,
  selectCurrentActivity,
  selectAgentStatus,
  selectThinkingSteps,
  settleThinkingSteps,
} from '../agent/activityUtils.js';
import { selectCurrentBookingStep, selectCompletedSteps } from '../agent/bookingProgress.js';
import {
  selectChatMessages,
  selectChatConversationId,
  setChatMessages,
  setChatConversationId,
  resetChat,
} from '../../../store/slices/chatSlice.js';

export const useChatStream = () => {
  const { axios, user } = useAppContext();
  const dispatch = useDispatch();

  const messages = useSelector(selectChatMessages);
  const conversationId = useSelector(selectChatConversationId);

  const messagesRef = useRef(messages);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const conversationIdRef = useRef(conversationId);
  useEffect(() => {
    conversationIdRef.current = conversationId;
  }, [conversationId]);

  const setMessages = useCallback(
    (updater) => {
      const nextMessages = typeof updater === 'function' ? updater(messagesRef.current) : updater;
      messagesRef.current = nextMessages;
      dispatch(setChatMessages(nextMessages));
    },
    [dispatch]
  );

  const setConversationId = useCallback(
    (id) => {
      conversationIdRef.current = id;
      dispatch(setChatConversationId(id));
    },
    [dispatch]
  );

  const [loading, setLoading] = useState(false);
  const [activeTool, setActiveTool] = useState(null);
  const [error, setError] = useState('');
  const abortControllerRef = useRef(null);

  // Normalized agent event stream
  const [agentEvents, dispatchAgentEvent] = useReducer(agentEventReducer, INITIAL_AGENT_EVENTS);

  // Derived state from the single source of truth (agentEvents)
  const activities = useMemo(() => selectActivities(agentEvents), [agentEvents]);
  const currentActivity = useMemo(() => selectCurrentActivity(agentEvents), [agentEvents]);
  const agentStatus = useMemo(() => selectAgentStatus(agentEvents, loading), [agentEvents, loading]);
  const thinkingSteps = useMemo(() => selectThinkingSteps(agentEvents, loading), [agentEvents, loading]);
  const currentStep = useMemo(() => selectCurrentBookingStep(agentEvents, messages), [agentEvents, messages]);
  const completedSteps = useMemo(() => selectCompletedSteps(agentEvents, messages), [agentEvents, messages]);

  // Load existing conversation on mount or when user changes
  useEffect(() => {
    let isMounted = true;
    const loadConversation = async () => {
      try {
        const activeConvId = conversationIdRef.current;
        const { data } = await axios.get('/api/chat/conversation', {
          params: activeConvId ? { conversationId: activeConvId } : undefined,
        });
        if (!isMounted) return;

        if (data?.conversation) {
          setConversationId(data.conversation._id);
          const restored = data.conversation.messages || [];
          if (data.conversation.draft && restored.at(-1)?.role === 'assistant') {
            const lastIndex = restored.length - 1;
            const lastMsg = restored[lastIndex];
            if (!lastMsg.bookingSummary && !lastMsg.widgets?.some((w) => w.type === 'booking_summary')) {
              restored[lastIndex] = {
                ...lastMsg,
                bookingSummary: data.conversation.draft,
              };
            }
          }
          if (restored.length > 0) {
            setMessages(restored);
          }
        } else if (!activeConvId) {
          // Initialize a new conversation ID for this session
          const newRes = await axios.post('/api/chat/new', {});
          if (isMounted && newRes.data?.conversationId) {
            setConversationId(newRes.data.conversationId);
          }
        }
      } catch {
        // Conversation remains usable even if initial load fails
      }
    };

    loadConversation();
    return () => {
      isMounted = false;
    };
  }, [axios, setConversationId, setMessages, user]);

  const abortStream = useCallback(() => {
    if (abortControllerRef.current) {
      console.log('[Client:Chat] ⏹️ Aborting active stream');
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
      setLoading(false);
      setActiveTool(null);
      dispatchAgentEvent({
        type: 'AGENT_STATUS',
        payload: { status: 'idle', message: 'Stream stopped' },
      });
    }
  }, []);

  const sendMessage = useCallback(
    async (rawContent) => {
      const content = rawContent?.trim();
      if (!content || loading) return;

      setError('');
      setActiveTool(null);

      const userMsg = { role: 'user', content };
      const currentHistory = [...messagesRef.current, userMsg];

      // Prepare empty assistant placeholder message for streaming
      const assistantPlaceholder = {
        role: 'assistant',
        content: '',
        widgets: [],
        bookingSummary: null,
        // Process steps live on the message so they stay with the turn they belong to.
        steps: selectThinkingSteps(INITIAL_AGENT_EVENTS, true),
        isStreaming: true,
      };

      setMessages([...currentHistory, assistantPlaceholder]);
      setLoading(true);
      dispatchAgentEvent({ type: 'RESET' });

      const controller = new AbortController();
      abortControllerRef.current = controller;

      // Mirror of the agent events for this turn, so the steps can be stored on the message.
      let turnEvents = INITIAL_AGENT_EVENTS;
      const recordAgentEvent = (action) => {
        turnEvents = agentEventReducer(turnEvents, action);
        dispatchAgentEvent(action);
        const steps = selectThinkingSteps(turnEvents, true);
        setMessages((prev) => {
          const lastIndex = prev.length - 1;
          if (lastIndex < 0 || prev[lastIndex].role !== 'assistant') return prev;
          const updated = [...prev];
          updated[lastIndex] = { ...updated[lastIndex], steps };
          return updated;
        });
      };

      try {
        const activeConvId = conversationIdRef.current;
        console.log('[Client:Chat] 🚀 Dispatching message:', {
          message: content.slice(0, 80),
          conversationId: activeConvId,
          isGuest: !user,
        });

        const token = getToken();
        const headers = {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        };

        const payload = {
          message: content,
          ...(activeConvId ? { conversationId: activeConvId } : {}),
          guestHistory: user
            ? undefined
            : messagesRef.current
                .slice(-14)
                .map(({ role, content: text }) => ({ role, content: text })),
        };

        const baseUrl = import.meta.env.VITE_BASE_URL || '';
        console.log('[Client:Chat] 📡 SSE connection initiated to /api/chat/stream');
        const response = await fetch(`${baseUrl}/api/chat/stream`, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
          signal: controller.signal,
        });

        if (!response.ok) {
          const errorData = await response.json().catch(() => ({}));
          throw new Error(errorData.message || `Request failed with status ${response.status}`);
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';
        let streamedContent = '';
        let tokenCount = 0;
        const accumulatedWidgets = [];
        let finalBookingSummary = null;

        const pushWidgetDeduplicated = (w) => {
          if (!w) return;
          const key = `${w.type}-${JSON.stringify(w)}`;
          if (!accumulatedWidgets.some((existing) => `${existing.type}-${JSON.stringify(existing)}` === key)) {
            accumulatedWidgets.push(w);
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed || !trimmed.startsWith('data:')) continue;

            const rawData = trimmed.slice(5).trim();
            if (rawData === '[DONE]') continue;

            try {
              const event = JSON.parse(rawData);

              if (event.type === 'token') {
                if (tokenCount === 0) {
                  console.log('[Client:Chat] 💬 First token received from stream');
                }
                tokenCount++;
                streamedContent += event.token;
                setMessages((prev) => {
                  const updated = [...prev];
                  const lastIndex = updated.length - 1;
                  if (lastIndex >= 0 && updated[lastIndex].role === 'assistant') {
                    updated[lastIndex] = {
                      ...updated[lastIndex],
                      content: streamedContent,
                    };
                  }
                  return updated;
                });
              } else if (event.type === 'tool_start') {
                console.log(`[Client:Chat] ⚙️ tool_start received: "${event.tool}"`, event.input);
                setActiveTool({ name: event.tool, input: event.input });
                recordAgentEvent({
                  type: 'TOOL_START',
                  payload: { toolName: event.tool, input: event.input, timestamp: Date.now() },
                });
              } else if (event.type === 'tool_end') {
                console.log(`[Client:Chat] ⚙️ tool_end received: "${event.tool}"`, {
                  hasWidget: !!event.widget,
                  widgetType: event.widget?.type,
                });
                setActiveTool(null);
                recordAgentEvent({
                  type: 'TOOL_SUCCESS',
                  payload: {
                    toolName: event.tool,
                    output: event.output,
                    timestamp: Date.now(),
                  },
                });

                if (event.widget) {
                  pushWidgetDeduplicated(event.widget);
                  if (event.widget.type === 'booking_summary') {
                    finalBookingSummary = event.widget.bookingSummary;
                  }
                  setMessages((prev) => {
                    const updated = [...prev];
                    const lastIndex = updated.length - 1;
                    if (lastIndex >= 0 && updated[lastIndex].role === 'assistant') {
                      updated[lastIndex] = {
                        ...updated[lastIndex],
                        widgets: [...accumulatedWidgets],
                        bookingSummary: finalBookingSummary || updated[lastIndex].bookingSummary,
                      };
                    }
                    return updated;
                  });
                }
              } else if (event.type === 'ui') {
                console.log(`[Client:Chat] 🎨 ui event received: ${event.widget?.type}`);
                if (event.widget) {
                  pushWidgetDeduplicated(event.widget);
                  if (event.widget.type === 'booking_summary') {
                    finalBookingSummary = event.widget.bookingSummary;
                  }
                  setMessages((prev) => {
                    const updated = [...prev];
                    const lastIndex = updated.length - 1;
                    if (lastIndex >= 0 && updated[lastIndex].role === 'assistant') {
                      updated[lastIndex] = {
                        ...updated[lastIndex],
                        widgets: [...accumulatedWidgets],
                        bookingSummary: finalBookingSummary || updated[lastIndex].bookingSummary,
                      };
                    }
                    return updated;
                  });
                }
              } else if (event.type === 'done') {
                console.log('[Client:Chat] ✅ Stream complete [done]:', {
                  conversationId: event.conversationId,
                  chars: streamedContent.length,
                  tokenCount,
                  widgets: accumulatedWidgets.length,
                  hasBookingSummary: !!event.bookingSummary,
                });
                if (event.conversationId) {
                  setConversationId(event.conversationId);
                }
                if (event.bookingSummary) finalBookingSummary = event.bookingSummary;

                if (Array.isArray(event.generativeWidgets)) {
                  for (const gw of event.generativeWidgets) {
                    pushWidgetDeduplicated(gw);
                  }
                }

                setMessages((prev) => {
                  const updated = [...prev];
                  const lastIndex = updated.length - 1;
                  if (lastIndex >= 0 && updated[lastIndex].role === 'assistant') {
                    updated[lastIndex] = {
                      ...updated[lastIndex],
                      content: streamedContent || event.message || updated[lastIndex].content,
                      bookingSummary: finalBookingSummary,
                      widgets: [...accumulatedWidgets],
                      steps: settleThinkingSteps(updated[lastIndex].steps),
                      isStreaming: false,
                    };
                  }
                  return updated;
                });
              } else if (event.type === 'error') {
                console.error('[Client:Chat] ❌ Stream error event:', event.message);
                setError(event.message || 'An error occurred during streaming.');
                recordAgentEvent({
                  type: 'TOOL_ERROR',
                  payload: {
                    message: event.message,
                    timestamp: Date.now(),
                  },
                });
              }
            } catch (parseErr) {
              console.warn('Could not parse SSE chunk:', rawData, parseErr);
            }
          }
        }

        // Finalize streaming state
        setMessages((prev) => {
          const updated = [...prev];
          const lastIndex = updated.length - 1;
          if (lastIndex >= 0 && updated[lastIndex].role === 'assistant') {
            updated[lastIndex] = {
              ...updated[lastIndex],
              steps: settleThinkingSteps(updated[lastIndex].steps),
              isStreaming: false,
            };
          }
          return updated;
        });
      } catch (reqErr) {
        if (reqErr.name === 'AbortError') {
          console.log('[Client:Chat] ⏹️ Stream aborted by user');
          return;
        }
        console.error('[Client:Chat] ❌ Stream request failed:', reqErr.message);
        setError(reqErr.message || 'The assistant is currently unavailable.');
        recordAgentEvent({
          type: 'TOOL_ERROR',
          payload: {
            message: reqErr.message || 'The assistant is currently unavailable.',
            timestamp: Date.now(),
          },
        });
        // Clean up empty assistant message on failure
        setMessages((prev) => {
          const last = prev.at(-1);
          if (last?.role === 'assistant' && !last.content && !last.widgets?.length) {
            return prev.slice(0, -1);
          }
          return prev;
        });
      } finally {
        // Aborted or failed turns must not keep a spinner or a "streaming" flag behind.
        setMessages((prev) => {
          const lastIndex = prev.length - 1;
          const last = prev[lastIndex];
          if (!last || last.role !== 'assistant' || (!last.isStreaming && !last.steps?.some((st) => st.status === 'active'))) {
            return prev;
          }
          const updated = [...prev];
          updated[lastIndex] = { ...last, steps: settleThinkingSteps(last.steps), isStreaming: false };
          return updated;
        });
        setLoading(false);
        setActiveTool(null);
        abortControllerRef.current = null;
      }
    },
    [user, loading, setConversationId, setMessages]
  );

  const startNewChat = useCallback(async () => {
    console.log('[Client:Chat] 🔄 Starting new chat session');
    abortStream();
    setError('');
    setActiveTool(null);
    dispatchAgentEvent({ type: 'RESET' });
    try {
      const { data } = await axios.post('/api/chat/new', {});
      dispatch(resetChat());
      if (data?.conversationId) {
        setConversationId(data.conversationId);
      }
    } catch {
      setError('Could not start a new chat.');
    }
  }, [abortStream, axios, dispatch, setConversationId]);

  return {
    messages,
    loading,
    error,
    activeTool,
    conversationId,
    sendMessage,
    abortStream,
    startNewChat,
    // Agentic state
    agentEvents,
    activities,
    currentActivity,
    agentStatus,
    thinkingSteps,
    currentStep,
    completedSteps,
  };
};

export default useChatStream;
