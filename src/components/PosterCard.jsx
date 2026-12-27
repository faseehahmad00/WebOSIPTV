import { proxyImageUrl } from '../api/xtream';

export function PosterCard({
  title,
  subtitle,
  image,
  onClick,
  onFocus,
  className = '',
  channel = false,
  focusKey,
}) {
  return (
    <button
      type="button"
      className={`poster-card focusable ${channel ? 'channel-card' : ''} ${className}`}
      data-focusable="true"
      data-focus-key={focusKey}
      onClick={onClick}
      onFocus={onFocus}
    >
      <div className="thumb-wrap">
        <img
          className="thumb"
          src={image || ''}
          alt=""
          onError={(e) => {
            const el = e.currentTarget;
            if (!el.dataset.proxyTried && image) {
              el.dataset.proxyTried = '1';
              const proxied = proxyImageUrl(image);
              if (proxied && proxied !== image) {
                el.src = proxied;
                return;
              }
            }
            el.classList.add('image-missing');
          }}
        />
        <div className="title-bar" title={title}>
          {title}
        </div>
      </div>
      {subtitle ? (
        <div className="meta">
          <div className="sub">{subtitle}</div>
        </div>
      ) : null}
    </button>
  );
}
