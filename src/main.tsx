import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { bootNativeApp } from './native/nativeBoot';
import { installApiBridge } from './offline/apiBridge';
import { schedulePhoneAiWarmUp } from './offline/offlineAi';

// Android app: API calls to the server, offline cache and on-phone AI (before any fetch).
installApiBridge();
bootNativeApp();
schedulePhoneAiWarmUp();

createRoot(document.getElementById('root')!).render(<App />);
