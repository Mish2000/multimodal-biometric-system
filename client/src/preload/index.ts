// The page's narrow window to the main process (H26): named server routes, the theme, the links that
// opened the client (H32) and the state of the local server it starts (H67), nothing else.
import { contextBridge, ipcRenderer } from 'electron'
import type { MbsBridge } from '../shared/bridge'

const bridge: MbsBridge = {
  call: (route, body, id) => ipcRenderer.invoke('mbs:call', route, body, id),
  // H67: the local server the client starts.
  server: () => ipcRenderer.invoke('mbs:server'),
  onServer: (listener) => {
    const pass = (_event: unknown, state: Parameters<typeof listener>[0]) => listener(state)
    ipcRenderer.on('mbs:server', pass)
    return () => {
      ipcRenderer.removeListener('mbs:server', pass)
    }
  },
  startServer: () => ipcRenderer.send('mbs:server-start'),
  setTheme: (theme) => ipcRenderer.send('mbs:theme', theme),
  takeLink: () => ipcRenderer.invoke('mbs:take-link'),
  displays: () => ipcRenderer.invoke('mbs:displays'),
  onDisplays: (listener) => {
    const pass = (_event: unknown, state: Parameters<typeof listener>[0]) => listener(state)
    ipcRenderer.on('mbs:displays', pass)
    return () => {
      ipcRenderer.removeListener('mbs:displays', pass)
    }
  },
  onLink: (listener) => {
    const notify = () => listener()
    ipcRenderer.on('mbs:link', notify)
    return () => {
      ipcRenderer.removeListener('mbs:link', notify)
    }
  },
  enrolFingerprint: (finger) => ipcRenderer.invoke('mbs:enrol', finger),
  cancelEnrolment: () => ipcRenderer.send('mbs:enrol-cancel'),
  onEnrolment: (listener) => {
    const pass = (_event: unknown, enrolmentEvent: Parameters<typeof listener>[0]) => listener(enrolmentEvent)
    ipcRenderer.on('mbs:enrolment', pass)
    return () => {
      ipcRenderer.removeListener('mbs:enrolment', pass)
    }
  },
  verifyFingerprint: (finger, runId, algorithm, captureFrom) => ipcRenderer.invoke('mbs:verify', finger, runId, algorithm, captureFrom),
  cancelVerification: (runId) => ipcRenderer.send('mbs:verify-cancel', runId),
  onVerification: (runId, listener) => {
    const pass = (_event: unknown, receivedId: string, verificationEvent: Parameters<typeof listener>[0]) => {
      if (receivedId === runId) listener(verificationEvent)
    }
    ipcRenderer.on('mbs:verification', pass)
    return () => {
      ipcRenderer.removeListener('mbs:verification', pass)
    }
  },
  identifyFingerprint: (runId, algorithm, captureFrom) => ipcRenderer.invoke('mbs:identify', runId, algorithm, captureFrom),
  cancelIdentification: (runId) => ipcRenderer.send('mbs:identify-cancel', runId),
  onIdentification: (runId, listener) => {
    const pass = (_event: unknown, receivedId: string, identificationEvent: Parameters<typeof listener>[0]) => {
      if (receivedId === runId) listener(identificationEvent)
    }
    ipcRenderer.on('mbs:identification', pass)
    return () => { ipcRenderer.removeListener('mbs:identification', pass) }
  },
  fuse: (mode, runId, finger, samples) => ipcRenderer.invoke('mbs:fuse', mode, runId, finger, samples),
  cancelFusion: (runId) => ipcRenderer.send('mbs:fuse-cancel', runId),
  onFusion: (runId, listener) => {
    const pass = (_event: unknown, receivedId: string, fusionEvent: Parameters<typeof listener>[0]) => {
      if (receivedId === runId) listener(fusionEvent)
    }
    ipcRenderer.on('mbs:fusion', pass)
    return () => { ipcRenderer.removeListener('mbs:fusion', pass) }
  },
}

contextBridge.exposeInMainWorld('mbs', bridge)
