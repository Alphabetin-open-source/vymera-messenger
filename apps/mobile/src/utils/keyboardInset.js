import { useEffect, useRef, useState } from 'react';
import { Dimensions, Keyboard, Platform } from 'react-native';

// Some phones already shrink the screen when the keyboard opens
// (adjustResize). Others leave the window full height. Padding by the
// full keyboard height on a phone that already resized leaves a large
// empty gap, so only pad the part the layout did not absorb.
function overlapFrom(frame, baseHeight, laidOutHeight) {
  if (!frame) return 0;
  const reported = Math.round(frame.height || 0);
  const shrunk = baseHeight && laidOutHeight ? Math.max(0, baseHeight - laidOutHeight) : 0;
  const windowH = Dimensions.get('window').height;
  const screenY = typeof frame.screenY === 'number' ? Math.round(frame.screenY) : null;
  const fromScreen = screenY == null ? reported : Math.max(0, windowH - screenY);
  // Window already ends at the top of the keyboard, emoji row included.
  if (shrunk > 80 && Math.abs(shrunk - Math.max(reported, fromScreen)) < 36) return 0;
  // Window shrank, but the emoji / suggestion row is still covering the composer.
  if (shrunk > 80) {
    const missing = Math.max(0, fromScreen - shrunk, reported - shrunk);
    if (missing < 12) return 0;
    return Math.min(missing, 64);
  }
  // Window did not shrink. Sit the composer on the keyboard, with no extra gap.
  return fromScreen > 20 ? fromScreen : 0;
}

export function useKeyboardOverlap() {
  const [inset, setInset] = useState(0);
  const [visible, setVisible] = useState(false);
  const frame = useRef(null);
  const baseHeight = useRef(0);
  const laidOutHeight = useRef(0);

  const recompute = () => {
    setInset(overlapFrom(frame.current, baseHeight.current, laidOutHeight.current));
  };

  const onLayout = (e) => {
    const h = Math.round(e?.nativeEvent?.layout?.height || 0);
    if (!h) return;
    // Keep the tallest closed-keyboard height. A resize that arrives before
    // the keyboard event must not become the new baseline, or the composer
    // is padded twice and a gap opens above the emoji row.
    if (!frame.current && h >= baseHeight.current) baseHeight.current = h;
    laidOutHeight.current = h;
    recompute();
  };

  useEffect(() => {
    const onShow = (e) => {
      frame.current = e?.endCoordinates || null;
      setVisible(true);
      recompute();
      setTimeout(recompute, 60);
      setTimeout(recompute, 200);
    };
    const onHide = () => {
      frame.current = null;
      setVisible(false);
      if (laidOutHeight.current) baseHeight.current = laidOutHeight.current;
      setInset(0);
    };
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const show = Keyboard.addListener(showEvent, onShow);
    const hide = Keyboard.addListener(hideEvent, onHide);
    const dim = Dimensions.addEventListener('change', recompute);
    return () => {
      show.remove();
      hide.remove();
      dim?.remove?.();
    };
  }, []);

  return { inset, visible, onLayout };
}
