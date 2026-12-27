import { IconButton } from './Icons';

/**
 * Unified TV header: Back icon on the left, title, then right-side actions.
 */
export default function ScreenHeader({ title, subtitle, onBack, actions = null }) {
  return (
    <header className="screen-header">
      <div className="screen-header-left">
        {onBack ? (
          <IconButton
            icon="back"
            label="Back"
            className="screen-header-back"
            onClick={onBack}
          />
        ) : null}
        <div className="screen-header-titles">
          {title ? <h1>{title}</h1> : null}
          {subtitle ? <div className="subtitle">{subtitle}</div> : null}
        </div>
      </div>
      {actions ? <div className="screen-header-actions">{actions}</div> : null}
    </header>
  );
}
