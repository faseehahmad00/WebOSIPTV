import './Loader.css';

export default function Loader({ message = 'Loading…', fullScreen = false }) {
  return (
    <div className={`loader-wrap ${fullScreen ? 'loader-fullscreen' : ''}`}>
      <div className="loader-spinner" />
      <div className="loader-message">{message}</div>
    </div>
  );
}
