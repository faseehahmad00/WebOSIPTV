/** Inline SVG icons for TV UI (crisp at 1080p). */

export function Icon({ name, size = 28, className = '' }) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    xmlns: 'http://www.w3.org/2000/svg',
    className: `ui-icon ${className}`,
    'aria-hidden': true,
  };
  const stroke = {
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
  };

  switch (name) {
    case 'search':
      return (
        <svg {...common}>
          <circle cx="11" cy="11" r="7" {...stroke} />
          <path d="M20 20l-3.5-3.5" {...stroke} />
        </svg>
      );
    case 'heart':
      return (
        <svg {...common}>
          <path
            d="M12 21s-7-4.5-9.5-8.5C.5 9.5 2.5 5.5 6.5 5.5c2 0 3.2 1.2 3.5 1.6.3-.4 1.5-1.6 3.5-1.6 4 0 6 4 4 7C19 16.5 12 21 12 21z"
            fill="currentColor"
          />
        </svg>
      );
    case 'history':
      return (
        <svg {...common}>
          <path d="M3 12a9 9 0 1 0 3-6.7" {...stroke} />
          <path d="M3 4v5h5" {...stroke} />
          <path d="M12 7v5l3 2" {...stroke} />
        </svg>
      );
    case 'settings':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="3" {...stroke} />
          <path
            d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"
            {...stroke}
          />
        </svg>
      );
    case 'back':
      return (
        <svg {...common}>
          <path d="M15 18l-6-6 6-6" {...stroke} />
        </svg>
      );
    case 'refresh':
      return (
        <svg {...common}>
          <path d="M21 12a9 9 0 1 1-2.6-6.1" {...stroke} />
          <path d="M21 3v6h-6" {...stroke} />
        </svg>
      );
    case 'play':
      return (
        <svg {...common} viewBox="0 0 24 24">
          <path d="M8 5v14l11-7z" fill="currentColor" />
        </svg>
      );
    case 'pause':
      return (
        <svg {...common}>
          <path d="M7 5h3v14H7zM14 5h3v14h-3z" fill="currentColor" />
        </svg>
      );
    case 'rewind':
      return (
        <svg {...common}>
          <path d="M11 12L20 6v12L11 12z" fill="currentColor" />
          <path d="M4 12l9-6v12L4 12z" fill="currentColor" />
        </svg>
      );
    case 'forward':
      return (
        <svg {...common}>
          <path d="M13 12L4 6v12l9-6z" fill="currentColor" />
          <path d="M20 12l-9-6v12l9-6z" fill="currentColor" />
        </svg>
      );
    case 'prev':
      return (
        <svg {...common}>
          <path d="M15 6l-6 6 6 6" {...stroke} />
          <path d="M7 6v12" {...stroke} />
        </svg>
      );
    case 'next':
      return (
        <svg {...common}>
          <path d="M9 6l6 6-6 6" {...stroke} />
          <path d="M17 6v12" {...stroke} />
        </svg>
      );
    case 'live':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="4" fill="currentColor" />
          <circle cx="12" cy="12" r="8" {...stroke} />
        </svg>
      );
    case 'check':
      return (
        <svg {...common}>
          <path d="M5 12.5l4.5 4.5L19 7.5" {...stroke} />
        </svg>
      );
    default:
      return null;
  }
}

export function IconButton({ icon, label, onClick, className = '', disabled, size = 28, focusKey }) {
  return (
    <button
      type="button"
      className={`icon-btn focusable ${className}`}
      data-focusable="true"
      data-focus-key={focusKey}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon name={icon} size={size} />
    </button>
  );
}
