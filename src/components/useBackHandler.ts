import { useEffect } from 'react';
import { BackHandler } from 'react-native';

/** Android's back button calls `onBack` while the screen is shown. */
export function useBackHandler(onBack: () => void) {
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack]);
}
