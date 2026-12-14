import { CommonActions } from '@react-navigation/native';

/** Leave a call without falling back onto the green splash screen. */
export function returnHome(navigation) {
  const action = CommonActions.reset({
    index: 0,
    routes: [{ name: 'Main', state: { routes: [{ name: 'MainTabs' }] } }],
  });
  try {
    let nav = navigation;
    while (nav?.getParent?.()) nav = nav.getParent();
    (nav || navigation).dispatch(action);
  } catch (e) {
    try { navigation.navigate('MainTabs'); } catch (err) {}
  }
}
