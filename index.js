/**
 * @format
 */

import 'react-native-gesture-handler';
import { AppRegistry } from 'react-native';
import { enableFreeze } from 'react-native-screens';

import App from './App';
import {installCrashGuard} from './src/services/errors/crashGuard';
import { name as appName } from './app.json';

enableFreeze(false);
installCrashGuard(__DEV__);

AppRegistry.registerComponent(appName, () => App);
