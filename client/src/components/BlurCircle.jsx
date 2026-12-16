const BlurCircle = ({ top = 'auto', left = 'auto', right = 'auto', bottom = 'auto' }) => (
  <div
    aria-hidden="true"
    className="pointer-events-none absolute -z-50 aspect-square h-58 rounded-full bg-primary/20 blur-3xl"
    style={{ top, left, right, bottom }}
  />
);

export default BlurCircle;
