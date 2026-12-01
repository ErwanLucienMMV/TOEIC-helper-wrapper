import { bootstrapApplication } from '@angular/platform-browser';
import { AppComponent } from './app';
bootstrapApplication(AppComponent).catch(() => {
  document.body.textContent = 'Reading Room could not load. Please refresh to try again.';
});
