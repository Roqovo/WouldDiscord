const { contextBridge, ipcRenderer } = require("electron");

/**
 * Exposes safe mod bridge to renderer for themes, plugins,
 * voice UDP bypass controls, badge registry, and local Owner Panel authentication.
 */
contextBridge.exposeInMainWorld("WouldDiscord", {
    version: "0.3.4",
    platform: "desktop",
    getMods: () => ipcRenderer.invoke("would:get-mods"),
    getProxyPort: () => ipcRenderer.invoke("would:get-proxy-port"),
    getVoiceStatus: () => ipcRenderer.invoke("would:get-voice-status"),
    enableVoice: (strategyId) => ipcRenderer.invoke("would:enable-voice", strategyId),
    disableVoice: () => ipcRenderer.invoke("would:disable-voice"),
    getOwnerState: (discordId) => ipcRenderer.invoke("would:get-owner-state", discordId),
    setupOwner: (payload) => ipcRenderer.invoke("would:setup-owner", payload),
    unlockOwner: (payload) => ipcRenderer.invoke("would:unlock-owner", payload),
    lockOwner: () => ipcRenderer.invoke("would:lock-owner"),
    openDevTools: () => ipcRenderer.invoke("would:open-devtools"),
    getInstallMeta: () => ipcRenderer.invoke("would:get-install-meta"),
    getBadgeRegistry: () => ipcRenderer.invoke("would:get-badge-registry"),
    refreshBadgeRegistry: () => ipcRenderer.invoke("would:refresh-badge-registry"),
    saveBadgeRegistry: (registry) => ipcRenderer.invoke("would:save-badge-registry", registry),
    getAppIcons: () => ipcRenderer.invoke("would:get-app-icons"),
    setAppIcon: (iconId) => ipcRenderer.invoke("would:set-app-icon", iconId),
    getUserPlugins: () => ipcRenderer.invoke("would:get-user-plugins"),
    saveUserPlugins: (list) => ipcRenderer.invoke("would:save-user-plugins", list),
    openExternal: (url) => ipcRenderer.invoke("would:open-external", url)
});

window.addEventListener("DOMContentLoaded", () => {
    document.documentElement.dataset.wouldDiscord = "1";
});
