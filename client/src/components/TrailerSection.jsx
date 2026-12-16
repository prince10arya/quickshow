import { useState, useRef } from 'react';
import ReactPlayer from 'react-player';
import screenfull from 'screenfull';
import { Play, Pause, SpeakerHigh, SpeakerSlash, CornersOut, PictureInPicture } from '@phosphor-icons/react';
import { dummyTrailers } from '../assets/assets';
import SectionHeader from './SectionHeader';

const ControlButton = ({ label, onClick, children, className = '' }) => (
  <button
    type="button"
    onClick={onClick}
    aria-label={label}
    title={label}
    className={`grid h-9 w-9 place-items-center rounded-full text-white transition-colors hover:bg-white/15 ${className}`}
  >
    {children}
  </button>
);

const TrailerSection = () => {
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(0.8);
  const [pip, setPip] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [currentTrailer, setCurrentTrailer] = useState(dummyTrailers[0]);
  const playerWrapperRef = useRef(null);

  const toggleFullscreen = () => {
    if (screenfull.isEnabled) screenfull.toggle(playerWrapperRef.current);
  };

  const showControls = !isPlaying || isHovered;

  return (
    <section className="page-gutter relative overflow-hidden py-20 md:py-24">
      {isPlaying && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 flex items-center justify-center overflow-hidden">
          <div className="relative aspect-video w-full">
            <ReactPlayer
              url={currentTrailer.videoUrl}
              playing
              muted
              loop
              controls={false}
              width="100%"
              height="100%"
              className="absolute left-0 top-0 scale-125 blur-2xl brightness-[0.3]"
            />
          </div>
        </div>
      )}

      <SectionHeader title="Trailers" />

      <div
        ref={playerWrapperRef}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        onFocusCapture={() => setIsHovered(true)}
        className="relative mx-auto aspect-video w-full max-w-6xl overflow-hidden rounded-2xl bg-black ring-1 ring-white/10"
      >
        <ReactPlayer
          url={currentTrailer.videoUrl}
          playing={isPlaying}
          muted={isMuted}
          volume={volume}
          pip={pip}
          controls={false}
          width="100%"
          height="100%"
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
        />

        <div
          className={`absolute inset-x-0 bottom-0 flex items-center gap-1 bg-gradient-to-t from-black/90 via-black/50 to-transparent px-3 pb-3 pt-10 transition-opacity duration-200 ${
            showControls ? 'opacity-100' : 'pointer-events-none opacity-0'
          }`}
        >
          <ControlButton label={isPlaying ? 'Pause' : 'Play'} onClick={() => setIsPlaying((p) => !p)}>
            {isPlaying ? <Pause size={20} weight="fill" /> : <Play size={20} weight="fill" />}
          </ControlButton>
          <ControlButton label={isMuted ? 'Unmute' : 'Mute'} onClick={() => setIsMuted((m) => !m)} className="hidden sm:grid">
            {isMuted ? <SpeakerSlash size={20} /> : <SpeakerHigh size={20} />}
          </ControlButton>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={volume}
            aria-label="Volume"
            onChange={(e) => setVolume(parseFloat(e.target.value))}
            className="ml-1 hidden w-24 accent-primary sm:block"
          />
          <div className="ml-auto flex items-center gap-1">
            <ControlButton label="Picture in picture" onClick={() => setPip((p) => !p)}>
              <PictureInPicture size={20} />
            </ControlButton>
            <ControlButton label="Fullscreen" onClick={toggleFullscreen}>
              <CornersOut size={20} />
            </ControlButton>
          </div>
        </div>
      </div>

      <div className="mx-auto mt-6 grid max-w-6xl grid-cols-2 gap-3 sm:grid-cols-4 md:gap-4">
        {dummyTrailers.map((trailer, i) => {
          const active = trailer.videoUrl === currentTrailer.videoUrl;
          return (
            <button
              key={trailer.image}
              type="button"
              onClick={() => setCurrentTrailer(trailer)}
              aria-label={`Play trailer ${i + 1}`}
              aria-pressed={active}
              className={`group relative aspect-video overflow-hidden rounded-xl ring-2 transition ${
                active ? 'ring-primary' : 'ring-transparent hover:ring-white/30'
              }`}
            >
              <img src={trailer.image} alt="" loading="lazy" className={`h-full w-full object-cover transition ${active ? 'brightness-90' : 'brightness-60 group-hover:brightness-80'}`} />
              <span className="absolute inset-0 grid place-items-center">
                <span className="grid h-10 w-10 place-items-center rounded-full bg-zinc-950/60 backdrop-blur">
                  <Play size={16} weight="fill" />
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
};

export default TrailerSection;
