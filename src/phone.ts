import { useSyncExternalStore } from 'react';

// The same as `small:` in index.css. It is the size that says it, and not what the browser says it is: half the screen of a tablet is as small.
const small = matchMedia('(max-width: 599px), (max-height: 479px)');
const heard = (then: () => void) => {
  small.addEventListener('change', then);
  addEventListener('resize', then);
  return () => { small.removeEventListener('change', then); removeEventListener('resize', then); };
};
/** How wide the screen is if it is as small as that of a phone, and 0 if it is not. */
export const usePhone = () => useSyncExternalStore(heard, () => (small.matches ? innerWidth : 0));
