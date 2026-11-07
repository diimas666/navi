import {useEffect} from 'react';
import {StatusBar, StyleSheet, View} from 'react-native';
import {NavigationContainer, DarkTheme, DefaultTheme} from '@react-navigation/native';
import {GestureHandlerRootView} from 'react-native-gesture-handler';
import {SafeAreaProvider} from 'react-native-safe-area-context';

import {AppErrorBoundary} from './src/components/AppErrorBoundary';
import {UpdateModal} from './src/components/UpdateModal';
import {useAppServices} from './src/hooks/useAppServices';
import {useAppUpdate} from './src/hooks/useAppUpdate';
import {navigationRef} from './src/navigation/navigationRef';
import {RootNavigator, ToastBanner} from './src/navigation/RootNavigator';
import {useSessionStore} from './src/store/sessionStore';
import {useUiStore} from './src/store/uiStore';
import {ThemeProvider, useTheme} from './src/theme/ThemeProvider';

function Shell() {
  useAppServices();
  const {offer, updateNow, updateLater} = useAppUpdate();
  const driving = useSessionStore(state => state.driving);
  const toast = useUiStore(state => state.toast);
  useEffect(() => {
    if (!toast) {
      return;
    }
    const timer = setTimeout(() => useUiStore.getState().clearToast(), 3200);
    return () => clearTimeout(timer);
  }, [toast]);

  return (
    <View style={styles.fill}>
      <RootNavigator />
      <ToastBanner message={toast} />
      {offer && !driving ? (
        <UpdateModal version={offer.version} onUpdate={updateNow} onLater={updateLater} />
      ) : null}
    </View>
  );
}

function ThemedNavigation() {
  const {colors, mode} = useTheme();
  const base = mode === 'dark' ? DarkTheme : DefaultTheme;
  return (
    <>
      <StatusBar barStyle={mode === 'dark' ? 'light-content' : 'dark-content'} />
    <NavigationContainer
      ref={navigationRef}
      theme={{
        ...base,
        colors: {
          ...base.colors,
          background: colors.background,
          card: colors.backgroundRaised,
          primary: colors.accent,
          text: colors.textPrimary,
          border: colors.border,
        },
      }}>
      <Shell />
    </NavigationContainer>
    </>
  );
}

export default function App() {
  return (
    <GestureHandlerRootView style={styles.fill}>
      <SafeAreaProvider>
        <ThemeProvider>
          <AppErrorBoundary>
            <ThemedNavigation />
          </AppErrorBoundary>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  fill: {flex: 1},
});
