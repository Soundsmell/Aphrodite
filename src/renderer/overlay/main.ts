import { mount } from 'svelte';
import '../styles/glass.css';
import App from './App.svelte';

mount(App, {
  target: document.getElementById('app')!
});
