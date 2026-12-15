// Bridge for the first-run setup window. Deliberately tiny: it can save the
// server address and close the window, nothing else.

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('examSetup', {
  save(address, examKey) {
    return ipcRenderer.invoke('exam-shell:save-server', { url: address, key: examKey });
  },
  cancel() {
    ipcRenderer.send('exam-shell:close-setup');
  }
});
