import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { bootNativeApp } from './native/nativeBoot';

bootNativeApp();

createRoot(document.getElementById('root')!).render(<App />);
