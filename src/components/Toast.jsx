import { useEffect, useState, useCallback } from 'react';

let showToastExternal = null;

export function toast(message, type = 'info') {
  if (showToastExternal) showToastExternal(message, type);
}

export function ToastHost() {
  const [item, setItem] = useState(null);

  const show = useCallback((message, type = 'info') => {
    setItem({ message, type, id: Date.now() });
  }, []);

  useEffect(() => {
    showToastExternal = show;
    return () => {
      showToastExternal = null;
    };
  }, [show]);

  useEffect(() => {
    if (!item) return undefined;
    const t = setTimeout(() => setItem(null), 3200);
    return () => clearTimeout(t);
  }, [item]);

  if (!item) return null;
  return (
    <div className={`toast ${item.type === 'error' ? 'error' : ''} ${item.type === 'success' ? 'success' : ''}`}>
      {item.message}
    </div>
  );
}
