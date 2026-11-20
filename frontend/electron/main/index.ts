import { app, BrowserWindow } from 'electron';
import { registerIpcHandlers } from './ipc/registerHandlers';
import { createMainWindow } from './window/createMainWindow';

app.whenReady().then(() => {
  registerIpcHandlers();
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
