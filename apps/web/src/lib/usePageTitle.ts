import { useEffect } from 'react';

const APP = 'ReserveX';

/** Names the tab and the history entry after the page. Screen readers read it out first. */
export function usePageTitle(title?: string): void {
  useEffect(() => {
    document.title = title ? `${title} · ${APP}` : APP;
  }, [title]);
}
