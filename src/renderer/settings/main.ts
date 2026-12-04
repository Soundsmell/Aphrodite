import { mount } from 'svelte';
import '../styles/glass.css';
import '../styles/settings-pages.css';
import App from './App.svelte';

mount(App, {
  target: document.getElementById('app')!
});
