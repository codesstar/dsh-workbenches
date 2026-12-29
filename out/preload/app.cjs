"use strict";
const electron = require("electron");
const DESKTOP_IPC = {
  shortcutsInput: "dsh-desktop:shortcuts-input",
  shortcutsCloseWindow: "dsh-desktop:shortcuts-close-window",
  shortcutsGet: "dsh-desktop:shortcuts-get",
  shortcutsEdit: "dsh-desktop:shortcuts-edit",
  shortcutsChanged: "dsh-desktop:shortcuts-changed",
  shortcutsRecording: "dsh-desktop:shortcuts-recording",
  boot: "dsh-desktop:boot",
  bootFailed: "dsh-desktop:boot-failed",
  restartHarness: "dsh-desktop:restart-harness",
  webImportAction: "dsh-desktop:web-import-action",
  safeModeFrame: "dsh-desktop:safe-mode-frame",
  safeModeAction: "dsh-desktop:safe-mode-action",
  mobileOpen: "dsh-desktop:mobile-open",
  mobileStatus: "dsh-desktop:mobile-status",
  mobileStatusChanged: "dsh-desktop:mobile-status-changed",
  repairOpen: "dsh-desktop:repair-open",
  repairDraftGet: "dsh-desktop:repair-draft-get",
  repairDraftAck: "dsh-desktop:repair-draft-ack",
  directoryPick: "dsh-desktop:directory-pick",
  fileDragPrepare: "dsh-desktop:file-drag-prepare",
  fileDragCancel: "dsh-desktop:file-drag-cancel",
  fileDragStart: "dsh-desktop:file-drag-start",
  fileDragRelease: "dsh-desktop:file-drag-release",
  localeBootstrap: "dsh-desktop:locale-bootstrap",
  localeChanged: "dsh-desktop:locale-changed",
  windowFullscreen: "dsh-desktop:window-fullscreen"
};
const PLATFORM_IPC = {
  open: "dsh-platform:open",
  bounds: "dsh-platform:bounds",
  close: "dsh-platform:close"
};
const SCHEME = "dsh-app";
function setupDesktopStoragePersistence() {
  let initialData = {};
  try {
    initialData = electron.ipcRenderer.sendSync("dsh:storage-load-sync") ?? {};
  } catch (error) {
    console.warn("[desktop-storage] Failed to load initial storage sync:", error);
  }
  const serializedInitial = JSON.stringify(initialData);
  const injectionScript = `
(function() {
  try {
    const initial = ${serializedInitial};
    const memoryStore = new Map(Object.entries(initial));
    // Page preparation precedes repair-session navigation updates. Refresh the
    // in-memory snapshot when the authenticated boot gate opens, without writing
    // the stale page snapshot back to the active Profile.
    window.addEventListener('__dsh_storage_refresh__', function(event) {
      const data = event.detail;
      if (!data || typeof data !== 'object' || Array.isArray(data)) return;
      memoryStore.clear();
      for (const [key, value] of Object.entries(data)) {
        if (typeof value === 'string') memoryStore.set(key, value);
      }
    });

    const originalGetItem = Storage.prototype.getItem;
    const originalSetItem = Storage.prototype.setItem;
    const originalRemoveItem = Storage.prototype.removeItem;
    const originalClear = Storage.prototype.clear;
    const originalKey = Storage.prototype.key;

    Object.defineProperty(Storage.prototype, 'length', {
      get: function() {
        if (this === window.localStorage) return memoryStore.size;
        return 0;
      },
      configurable: true
    });

    Storage.prototype.getItem = function(key) {
      if (this === window.localStorage) {
        const k = String(key);
        return memoryStore.has(k) ? memoryStore.get(k) : null;
      }
      return originalGetItem.apply(this, arguments);
    };

    Storage.prototype.setItem = function(key, val) {
      if (this === window.localStorage) {
        const k = String(key);
        const v = String(val);
        memoryStore.set(k, v);
        window.dispatchEvent(new CustomEvent('__dsh_storage_sync__', {
          detail: { type: 'set', key: k, val: v }
        }));
        return;
      }
      return originalSetItem.apply(this, arguments);
    };

    Storage.prototype.removeItem = function(key) {
      if (this === window.localStorage) {
        const k = String(key);
        if (!memoryStore.has(k)) return;
        memoryStore.delete(k);
        window.dispatchEvent(new CustomEvent('__dsh_storage_sync__', {
          detail: { type: 'remove', key: k }
        }));
        return;
      }
      return originalRemoveItem.apply(this, arguments);
    };

    Storage.prototype.clear = function() {
      if (this === window.localStorage) {
        if (memoryStore.size === 0) return;
        memoryStore.clear();
        window.dispatchEvent(new CustomEvent('__dsh_storage_sync__', {
          detail: { type: 'clear' }
        }));
        return;
      }
      return originalClear.apply(this, arguments);
    };

    Storage.prototype.key = function(index) {
      if (this === window.localStorage) {
        const keys = Array.from(memoryStore.keys());
        return keys[index] ?? null;
      }
      return originalKey.apply(this, arguments);
    };

    try {
      const storageProxy = new Proxy(window.localStorage, {
        get(target, prop, receiver) {
          if (
            prop in target ||
            typeof prop === 'symbol' ||
            prop === 'getItem' ||
            prop === 'setItem' ||
            prop === 'removeItem' ||
            prop === 'clear' ||
            prop === 'key' ||
            prop === 'length'
          ) {
            return Reflect.get(target, prop, receiver);
          }
          return target.getItem(String(prop));
        },
        set(target, prop, value, receiver) {
          if (prop in target) {
            return Reflect.set(target, prop, value, receiver);
          }
          target.setItem(String(prop), String(value));
          return true;
        },
        deleteProperty(target, prop) {
          target.removeItem(String(prop));
          return true;
        }
      });

      Object.defineProperty(window, 'localStorage', {
        value: storageProxy,
        configurable: true,
        writable: true
      });
    } catch {
      // Ignore if Object.defineProperty on window.localStorage is restricted;
      // Storage.prototype overrides handle .getItem/.setItem regardless.
    }
  } catch (err) {
    console.error('[desktop-storage] Injected persistence setup failed:', err);
  }
})();
`;
  function inject() {
    const container = document.documentElement || document.head;
    if (container) {
      const script = document.createElement("script");
      script.textContent = injectionScript;
      container.appendChild(script);
      script.remove();
      return true;
    }
    return false;
  }
  if (!inject()) {
    const observer = new MutationObserver(() => {
      if (inject()) {
        observer.disconnect();
      }
    });
    observer.observe(document, { childList: true });
  }
  window.addEventListener("__dsh_storage_sync__", (event) => {
    const detail = event.detail;
    if (detail && typeof detail === "object") {
      electron.ipcRenderer.send("dsh:storage-sync", detail);
    }
  });
}
const SIDEBAR_BROWSER_IPC = {
  acquire: "sidebar-browser:acquire",
  release: "sidebar-browser:release",
  openRequested: "sidebar-browser:open-requested"
};
function createSidebarBrowserBridge() {
  const listeners = /* @__PURE__ */ new Map();
  const receive = (_event, request) => {
    if (typeof request !== "object" || request === null || !("lease" in request) || !("url" in request) || typeof request.lease !== "string" || typeof request.url !== "string") return;
    const callbacks = listeners.get(request.lease);
    if (!callbacks) return;
    for (const callback of [...callbacks]) {
      try {
        callback(request.url);
      } catch (error) {
        console.error("Sidebar browser link handler failed", error);
      }
    }
  };
  electron.ipcRenderer.on(SIDEBAR_BROWSER_IPC.openRequested, receive);
  window.addEventListener("unload", () => {
    electron.ipcRenderer.removeListener(SIDEBAR_BROWSER_IPC.openRequested, receive);
    listeners.clear();
  }, { once: true });
  return Object.freeze({
    acquire: (workspace) => electron.ipcRenderer.invoke(SIDEBAR_BROWSER_IPC.acquire, workspace),
    release: async (lease) => {
      listeners.delete(lease);
      await electron.ipcRenderer.invoke(SIDEBAR_BROWSER_IPC.release, lease);
    },
    onOpenRequested(lease, listener) {
      let callbacks = listeners.get(lease);
      if (!callbacks) {
        callbacks = /* @__PURE__ */ new Set();
        listeners.set(lease, callbacks);
      }
      callbacks.add(listener);
      return () => {
        callbacks.delete(listener);
        if (callbacks.size === 0 && listeners.get(lease) === callbacks) listeners.delete(lease);
      };
    }
  });
}
const PLATFORMS = {
  darwin: {
    platform: "darwin",
    clientPlatform: "macos",
    caption: "macos",
    nodeExecutable: "helper",
    loginEnvironment: "posix-shell",
    officialAccount: true,
    officialUpdates: true,
    officialDiagnostics: true
  },
  win32: {
    platform: "win32",
    clientPlatform: "windows",
    caption: "overlay",
    nodeExecutable: "self",
    loginEnvironment: "inherited",
    officialAccount: true,
    officialUpdates: true,
    officialDiagnostics: true
  },
  linux: {
    platform: "linux",
    clientPlatform: "linux",
    caption: "overlay",
    nodeExecutable: "self",
    loginEnvironment: "posix-shell",
    officialAccount: false,
    officialUpdates: false,
    officialDiagnostics: false
  }
};
function desktopPlatformAdapter(platform) {
  return Object.hasOwn(PLATFORMS, platform) ? PLATFORMS[platform] : void 0;
}
const WINDOWS_TITLEBAR_HEIGHT = 40;
function usesDesktopCaption(platform) {
  return desktopPlatformAdapter(platform)?.caption === "overlay";
}
const desktopMenuCommands = [
  "connect-phone",
  "restart-harness",
  "safe-mode",
  "show-harness-log",
  "check-for-updates",
  "undo",
  "redo",
  "cut",
  "copy",
  "paste",
  "select-all",
  "reload",
  "toggle-devtools",
  "zoom-reset",
  "zoom-in",
  "zoom-out",
  "toggle-fullscreen",
  "about",
  "explore-enterprise",
  "quit"
];
new Set(desktopMenuCommands);
function applyDesktopPlatform(root, platform) {
  root.dataset.platform = platform;
  delete root.dataset.dshDesktopWebShortcuts;
}
function markDesktopPlatform(document2, platform) {
  const mark = () => {
    const root = document2.documentElement;
    if (root !== null) applyDesktopPlatform(root, platform);
  };
  if (document2.documentElement === null) document2.addEventListener("DOMContentLoaded", mark, { once: true });
  else mark();
}
function mountMacosPreviewChrome(doc, getZoomFactor, subscribe) {
  const style = doc.createElement("style");
  style.dataset.dshMacosPreviewChrome = "";
  style.textContent = `
    html[data-platform="darwin"]:not([data-fullscreen])
    [data-sidebar-right-panel="fullscreen"] [data-dockkit-strip] {
      box-sizing: border-box;
      min-block-size: calc(38px / var(--dsh-macos-preview-zoom, 1));
    }
    html[data-platform="darwin"]:not([data-fullscreen])
    [data-sidebar-right-panel="fullscreen"]
    [data-dockkit-host="dock"][data-dockkit-column="0"] [data-dockkit-strip] {
      --dsh-dockkit-strip-inline-start: calc(88px / var(--dsh-macos-preview-zoom, 1));
    }
  `;
  const view = doc.defaultView;
  let fullscreen = false;
  const update = () => {
    const root = doc.documentElement;
    if (!root) return;
    if (!style.isConnected && doc.head) doc.head.append(style);
    root.style.setProperty("--dsh-macos-preview-zoom", String(Math.min(1, getZoomFactor())));
    if (fullscreen) root.dataset.fullscreen = "true";
    else delete root.dataset.fullscreen;
  };
  const unsubscribe = subscribe((value) => {
    fullscreen = value;
    update();
  });
  view?.addEventListener("resize", update);
  doc.addEventListener("DOMContentLoaded", update, { once: true });
  update();
  const dispose = () => {
    view?.removeEventListener("resize", update);
    view?.removeEventListener("unload", dispose);
    doc.removeEventListener("DOMContentLoaded", update);
    unsubscribe();
    doc.documentElement?.style.removeProperty("--dsh-macos-preview-zoom");
    doc.documentElement?.removeAttribute("data-fullscreen");
    style.remove();
  };
  view?.addEventListener("unload", dispose, { once: true });
  return dispose;
}
function mountMacosWindowTheme(doc, ipc) {
  const sync = () => {
    const source = doc.documentElement.getAttribute("data-ds-theme-source");
    const themeSource = source === "light" || source === "dark" || source === "system" ? source : void 0;
    void ipc.invoke("desktop-titlebar:set-theme", doc.body.hasAttribute("data-ds-dark-theme"), themeSource).catch((error) => console.warn("[desktop-theme] unable to synchronize window backdrop", error));
  };
  const observer = new MutationObserver(sync);
  observer.observe(doc.body, { attributes: true, attributeFilter: ["data-ds-dark-theme"] });
  observer.observe(doc.documentElement, { attributes: true, attributeFilter: ["data-ds-theme-source"] });
  sync();
  return () => observer.disconnect();
}
const DESKTOP_LOCALES = ["zh", "en", "ja", "es", "fr", "de", "ru", "pt"];
function desktopLocale(value) {
  if (typeof value !== "string") return void 0;
  const primary = value.trim().toLowerCase().replaceAll("_", "-").split("-")[0];
  return DESKTOP_LOCALES.find((locale2) => locale2 === primary);
}
function preloadProductName(args) {
  const prefix = "--dsh-product-name=";
  const value = args.find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
  if (!value) return "DSH Desktop";
  try {
    return decodeURIComponent(value) || "DSH Desktop";
  } catch {
    return "DSH Desktop";
  }
}
const en = {
  checkForUpdates: "Check for Updates…",
  update: "Update",
  updateLabel: "{app} update",
  latest: "You’re on the latest version",
  notes: "What’s new",
  noNotes: "No release notes for this version.",
  details: "View details",
  restarting: "Restarting…",
  install: "Restart and install",
  ok: "OK",
  retry: "Retry",
  close: "Close",
  ignore: "Ignore",
  current: "Current version v{version}",
  about: "About {app}",
  switchVersion: "Switch version",
  bundled: "bundled",
  harnessHint: "About the Harness version",
  harnessUpdated: "Harness is updated with {app}.",
  loadingVersions: "Loading versions…",
  versionsError: "Unable to load version list",
  rollback: "Roll back",
  noOlder: "No older versions available to roll back to",
  downgradeConfirm: "This downgrades to {version} (currently {current}). A downgrade does not migrate data written by newer versions and may be config-incompatible. Continue?",
  actionFailed: "The update action failed. Please try again.",
  serviceUnavailable: "Desktop update service is unavailable",
  unknown: "Unknown",
  desktopVersion: "{app} version: {version}",
  harnessVersion: "Bundled Harness version: {version}",
  checking: "Checking for updates",
  currently: "Currently on v{version}",
  available: "New version {version} available",
  readyDownload: "{version} is ready to download.",
  downloading: "Downloading update",
  ready: "Update ready",
  nextLaunch: "{version} will be applied on next launch.",
  upToDate: "Up to date",
  unsupported: "Automatic updates unavailable",
  website: "Download new versions from the website.",
  failed: "Update failed",
  unable: "Unable to check for or download updates.",
  downgrading: "Downgrading to {version}",
  rollingBack: "Rolling back v{current} to {version}",
  downgradeReady: "Downgrade {version} is ready to install",
  preparingDowngrade: "Preparing to downgrade to {version}",
  askUpdate: "{app}{version} is available. Update now?",
  downloaded: "{app}{version} is ready to install",
  appLatest: "{app} is up to date",
  buildUnsupported: "Automatic updates are unavailable in this build",
  applicationMenu: "Application menu",
  application: "Application",
  edit: "Edit",
  starting: "Starting {app}",
  firstLaunch: "First launch may take a moment.",
  stalled: "Startup is taking longer than usual",
  stillLoading: "Still loading. You can keep waiting; the app continues on its own once ready."
};
const messages = {
  en,
  zh: {
    checkForUpdates: "检查更新…",
    update: "更新",
    updateLabel: "{app} 更新",
    latest: "当前已是最新版本",
    notes: "更新日志",
    noNotes: "此版本暂无更新日志。",
    details: "查看详情",
    restarting: "正在重启…",
    install: "重新启动并安装",
    ok: "确定",
    retry: "重试",
    close: "关闭",
    ignore: "忽略",
    current: "当前版本 v{version}",
    about: "关于 {app}",
    switchVersion: "版本切换",
    bundled: "内置",
    harnessHint: "Harness 版本说明",
    harnessUpdated: "Harness 随 {app} 更新。",
    loadingVersions: "正在获取版本列表…",
    versionsError: "暂时无法获取版本列表",
    rollback: "历史版本（回退）",
    noOlder: "暂无可回退的历史版本",
    downgradeConfirm: "将降级到 {version}（当前 {current}）。降级不会迁移新版本写入的数据，可能导致配置不兼容。确定继续？",
    actionFailed: "操作失败，请重试。",
    serviceUnavailable: "桌面更新服务不可用。",
    unknown: "未知",
    desktopVersion: "{app} 版本：{version}",
    harnessVersion: "内置 Harness 版本：{version}",
    checking: "正在检查更新",
    currently: "当前 v{version}",
    available: "检测到新版本 {version}",
    readyDownload: "{version} 已发布，同意后开始下载。",
    downloading: "正在下载更新",
    ready: "更新已就绪",
    nextLaunch: "{version} 将在重启后生效。",
    upToDate: "已是最新版本",
    unsupported: "此版本不支持自动更新",
    website: "请从官网下载新版本。",
    failed: "更新失败",
    unable: "无法检查或下载更新。",
    downgrading: "正在降级到 {version}",
    rollingBack: "将当前 v{current} 回退到 {version}",
    downgradeReady: "降级包 {version} 已就绪，重启后生效",
    preparingDowngrade: "正在准备降级到 {version}",
    askUpdate: "发现新版本{version}，是否更新？",
    downloaded: "{app}{version} 已下载完成",
    appLatest: "{app} 已是最新版本",
    buildUnsupported: "当前版本不支持自动更新",
    applicationMenu: "应用菜单",
    application: "应用",
    edit: "编辑",
    starting: "正在启动 {app}",
    firstLaunch: "首次启动可能需要一点时间。",
    stalled: "启动时间较长",
    stillLoading: "仍在加载，可以继续等待；准备就绪后会自动进入。"
  },
  ja: {
    checkForUpdates: "更新を確認…",
    update: "更新",
    updateLabel: "{app} の更新",
    latest: "最新バージョンです",
    notes: "更新内容",
    noNotes: "このバージョンのリリースノートはありません。",
    details: "詳細を表示",
    restarting: "再起動中…",
    install: "再起動してインストール",
    ok: "OK",
    retry: "再試行",
    close: "閉じる",
    ignore: "無視",
    current: "現在のバージョン v{version}",
    about: "{app} について",
    switchVersion: "バージョン切替",
    bundled: "同梱",
    harnessHint: "Harness のバージョンについて",
    harnessUpdated: "Harness は {app} とともに更新されます。",
    loadingVersions: "バージョン一覧を取得中…",
    versionsError: "バージョン一覧を取得できません",
    rollback: "以前のバージョンに戻す",
    noOlder: "戻せる以前のバージョンはありません",
    downgradeConfirm: "{version} にダウングレードします（現在 {current}）。新しいバージョンで保存したデータは移行されず、設定に互換性がない場合があります。続行しますか？",
    actionFailed: "更新操作に失敗しました。再試行してください。",
    serviceUnavailable: "デスクトップ更新サービスを利用できません",
    unknown: "不明",
    desktopVersion: "{app} バージョン：{version}",
    harnessVersion: "同梱 Harness バージョン：{version}",
    checking: "更新を確認中",
    currently: "現在 v{version}",
    available: "新しいバージョン {version} があります",
    readyDownload: "{version} をダウンロードできます。",
    downloading: "更新をダウンロード中",
    ready: "更新の準備ができました",
    nextLaunch: "{version} は次回起動時に適用されます。",
    upToDate: "最新です",
    unsupported: "自動更新は利用できません",
    website: "公式サイトから新しいバージョンをダウンロードしてください。",
    failed: "更新に失敗しました",
    unable: "更新の確認またはダウンロードができません。",
    downgrading: "{version} にダウングレード中",
    rollingBack: "v{current} を {version} に戻しています",
    downgradeReady: "ダウングレード版 {version} をインストールできます",
    preparingDowngrade: "{version} へのダウングレードを準備中",
    askUpdate: "{app}{version} が利用可能です。更新しますか？",
    downloaded: "{app}{version} をインストールできます",
    appLatest: "{app} は最新です",
    buildUnsupported: "このビルドでは自動更新を利用できません",
    applicationMenu: "アプリケーションメニュー",
    application: "アプリケーション",
    edit: "編集",
    starting: "{app} を起動中",
    firstLaunch: "初回起動には時間がかかる場合があります。",
    stalled: "起動に通常より時間がかかっています",
    stillLoading: "読み込み中です。そのままお待ちください。準備ができると自動的に進みます。"
  },
  es: {
    checkForUpdates: "Buscar actualizaciones…",
    update: "Actualizar",
    updateLabel: "Actualización de {app}",
    latest: "Tienes la última versión",
    notes: "Novedades",
    noNotes: "No hay notas para esta versión.",
    details: "Ver detalles",
    restarting: "Reiniciando…",
    install: "Reiniciar e instalar",
    ok: "Aceptar",
    retry: "Reintentar",
    close: "Cerrar",
    ignore: "Ignorar",
    current: "Versión actual v{version}",
    about: "Acerca de {app}",
    switchVersion: "Cambiar versión",
    bundled: "incluido",
    harnessHint: "Acerca de la versión de Harness",
    harnessUpdated: "Harness se actualiza junto con {app}.",
    loadingVersions: "Cargando versiones…",
    versionsError: "No se pudo cargar la lista de versiones",
    rollback: "Volver a una versión anterior",
    noOlder: "No hay versiones anteriores disponibles",
    downgradeConfirm: "Se instalará {version} (actual: {current}). La versión anterior no migra los datos guardados por versiones nuevas y puede ser incompatible con la configuración. ¿Continuar?",
    actionFailed: "La operación de actualización falló. Inténtalo de nuevo.",
    serviceUnavailable: "El servicio de actualización no está disponible",
    unknown: "Desconocida",
    desktopVersion: "Versión de {app}: {version}",
    harnessVersion: "Versión de Harness incluida: {version}",
    checking: "Buscando actualizaciones",
    currently: "Versión actual v{version}",
    available: "Nueva versión {version} disponible",
    readyDownload: "{version} está lista para descargar.",
    downloading: "Descargando actualización",
    ready: "Actualización lista",
    nextLaunch: "{version} se aplicará en el próximo inicio.",
    upToDate: "Actualizado",
    unsupported: "Actualizaciones automáticas no disponibles",
    website: "Descarga nuevas versiones desde el sitio web.",
    failed: "Error de actualización",
    unable: "No se pueden buscar o descargar actualizaciones.",
    downgrading: "Instalando versión anterior {version}",
    rollingBack: "Volviendo de v{current} a {version}",
    downgradeReady: "La versión anterior {version} está lista para instalar",
    preparingDowngrade: "Preparando la instalación de {version}",
    askUpdate: "{app}{version} está disponible. ¿Actualizar ahora?",
    downloaded: "{app}{version} está listo para instalar",
    appLatest: "{app} está actualizado",
    buildUnsupported: "Esta compilación no admite actualizaciones automáticas",
    applicationMenu: "Menú de aplicación",
    application: "Aplicación",
    edit: "Editar",
    starting: "Iniciando {app}",
    firstLaunch: "El primer inicio puede tardar un momento.",
    stalled: "El inicio está tardando más de lo habitual",
    stillLoading: "Sigue cargando. Puedes esperar; la aplicación continuará automáticamente cuando esté lista."
  },
  fr: {
    checkForUpdates: "Rechercher des mises à jour…",
    update: "Mettre à jour",
    updateLabel: "Mise à jour de {app}",
    latest: "Vous utilisez la dernière version",
    notes: "Nouveautés",
    noNotes: "Aucune note pour cette version.",
    details: "Voir les détails",
    restarting: "Redémarrage…",
    install: "Redémarrer et installer",
    ok: "OK",
    retry: "Réessayer",
    close: "Fermer",
    ignore: "Ignorer",
    current: "Version actuelle v{version}",
    about: "À propos de {app}",
    switchVersion: "Changer de version",
    bundled: "inclus",
    harnessHint: "À propos de la version de Harness",
    harnessUpdated: "Harness est mis à jour avec {app}.",
    loadingVersions: "Chargement des versions…",
    versionsError: "Impossible de charger les versions",
    rollback: "Revenir à une version précédente",
    noOlder: "Aucune version précédente disponible",
    downgradeConfirm: "Passer à {version} (version actuelle : {current}). Le retour ne migre pas les données des versions plus récentes et peut être incompatible avec la configuration. Continuer ?",
    actionFailed: "La mise à jour a échoué. Réessayez.",
    serviceUnavailable: "Le service de mise à jour est indisponible",
    unknown: "Inconnue",
    desktopVersion: "Version de {app} : {version}",
    harnessVersion: "Version de Harness incluse : {version}",
    checking: "Recherche de mises à jour",
    currently: "Version actuelle v{version}",
    available: "Nouvelle version {version} disponible",
    readyDownload: "{version} peut être téléchargée.",
    downloading: "Téléchargement de la mise à jour",
    ready: "Mise à jour prête",
    nextLaunch: "{version} sera appliquée au prochain lancement.",
    upToDate: "À jour",
    unsupported: "Mises à jour automatiques indisponibles",
    website: "Téléchargez les nouvelles versions depuis le site web.",
    failed: "Échec de la mise à jour",
    unable: "Impossible de rechercher ou télécharger les mises à jour.",
    downgrading: "Retour à {version}",
    rollingBack: "Retour de v{current} à {version}",
    downgradeReady: "La version précédente {version} est prête à installer",
    preparingDowngrade: "Préparation du retour à {version}",
    askUpdate: "{app}{version} est disponible. Mettre à jour ?",
    downloaded: "{app}{version} est prêt à installer",
    appLatest: "{app} est à jour",
    buildUnsupported: "Cette version ne permet pas les mises à jour automatiques",
    applicationMenu: "Menu de l’application",
    application: "Application",
    edit: "Édition",
    starting: "Démarrage de {app}",
    firstLaunch: "Le premier lancement peut prendre un moment.",
    stalled: "Le démarrage prend plus de temps que prévu",
    stillLoading: "Chargement en cours. Vous pouvez patienter ; l’application continuera automatiquement une fois prête."
  },
  de: {
    checkForUpdates: "Nach Updates suchen…",
    update: "Aktualisieren",
    updateLabel: "{app}-Update",
    latest: "Du verwendest die neueste Version",
    notes: "Neuerungen",
    noNotes: "Keine Versionshinweise für diese Version.",
    details: "Details anzeigen",
    restarting: "Neustart…",
    install: "Neu starten und installieren",
    ok: "OK",
    retry: "Erneut versuchen",
    close: "Schließen",
    ignore: "Ignorieren",
    current: "Aktuelle Version v{version}",
    about: "Über {app}",
    switchVersion: "Version wechseln",
    bundled: "enthalten",
    harnessHint: "Über die Harness-Version",
    harnessUpdated: "Harness wird zusammen mit {app} aktualisiert.",
    loadingVersions: "Versionen werden geladen…",
    versionsError: "Versionsliste konnte nicht geladen werden",
    rollback: "Zurück zur älteren Version",
    noOlder: "Keine älteren Versionen verfügbar",
    downgradeConfirm: "Auf {version} zurücksetzen (aktuell {current}). Daten neuerer Versionen werden nicht migriert; die Konfiguration kann inkompatibel sein. Fortfahren?",
    actionFailed: "Die Aktualisierung ist fehlgeschlagen. Bitte erneut versuchen.",
    serviceUnavailable: "Der Update-Dienst ist nicht verfügbar",
    unknown: "Unbekannt",
    desktopVersion: "{app}-Version: {version}",
    harnessVersion: "Enthaltene Harness-Version: {version}",
    checking: "Nach Updates suchen",
    currently: "Aktuell v{version}",
    available: "Neue Version {version} verfügbar",
    readyDownload: "{version} steht zum Download bereit.",
    downloading: "Update wird heruntergeladen",
    ready: "Update bereit",
    nextLaunch: "{version} wird beim nächsten Start angewendet.",
    upToDate: "Aktuell",
    unsupported: "Automatische Updates nicht verfügbar",
    website: "Neue Versionen von der Website herunterladen.",
    failed: "Update fehlgeschlagen",
    unable: "Updates können nicht gesucht oder heruntergeladen werden.",
    downgrading: "Rückkehr zu {version}",
    rollingBack: "v{current} wird auf {version} zurückgesetzt",
    downgradeReady: "Die ältere Version {version} ist zur Installation bereit",
    preparingDowngrade: "Rückkehr zu {version} wird vorbereitet",
    askUpdate: "{app}{version} ist verfügbar. Jetzt aktualisieren?",
    downloaded: "{app}{version} ist zur Installation bereit",
    appLatest: "{app} ist aktuell",
    buildUnsupported: "Dieser Build unterstützt keine automatischen Updates",
    applicationMenu: "Anwendungsmenü",
    application: "Anwendung",
    edit: "Bearbeiten",
    starting: "{app} wird gestartet",
    firstLaunch: "Der erste Start kann etwas dauern.",
    stalled: "Der Start dauert länger als gewöhnlich",
    stillLoading: "Wird noch geladen. Du kannst warten; die Anwendung fährt automatisch fort, sobald sie bereit ist."
  },
  ru: {
    checkForUpdates: "Проверить обновления…",
    update: "Обновить",
    updateLabel: "Обновление {app}",
    latest: "Установлена последняя версия",
    notes: "Что нового",
    noNotes: "Для этой версии нет описания изменений.",
    details: "Подробнее",
    restarting: "Перезапуск…",
    install: "Перезапустить и установить",
    ok: "ОК",
    retry: "Повторить",
    close: "Закрыть",
    ignore: "Пропустить",
    current: "Текущая версия v{version}",
    about: "О {app}",
    switchVersion: "Сменить версию",
    bundled: "встроенный",
    harnessHint: "О версии Harness",
    harnessUpdated: "Harness обновляется вместе с {app}.",
    loadingVersions: "Загрузка версий…",
    versionsError: "Не удалось загрузить список версий",
    rollback: "Вернуться к прежней версии",
    noOlder: "Предыдущие версии недоступны",
    downgradeConfirm: "Будет установлена {version} (сейчас {current}). Данные новых версий не преобразуются, настройки могут оказаться несовместимыми. Продолжить?",
    actionFailed: "Не удалось выполнить обновление. Повторите попытку.",
    serviceUnavailable: "Служба обновления недоступна",
    unknown: "Неизвестно",
    desktopVersion: "Версия {app}: {version}",
    harnessVersion: "Встроенная версия Harness: {version}",
    checking: "Проверка обновлений",
    currently: "Текущая версия v{version}",
    available: "Доступна новая версия {version}",
    readyDownload: "{version} готова к загрузке.",
    downloading: "Загрузка обновления",
    ready: "Обновление готово",
    nextLaunch: "{version} будет применена при следующем запуске.",
    upToDate: "Обновлений нет",
    unsupported: "Автоматическое обновление недоступно",
    website: "Загрузите новую версию с сайта.",
    failed: "Ошибка обновления",
    unable: "Не удалось проверить или загрузить обновления.",
    downgrading: "Возврат к {version}",
    rollingBack: "Возврат с v{current} к {version}",
    downgradeReady: "Предыдущая версия {version} готова к установке",
    preparingDowngrade: "Подготовка возврата к {version}",
    askUpdate: "Доступна {app}{version}. Обновить сейчас?",
    downloaded: "{app}{version} готова к установке",
    appLatest: "{app} обновлён",
    buildUnsupported: "Эта сборка не поддерживает автоматическое обновление",
    applicationMenu: "Меню приложения",
    application: "Приложение",
    edit: "Правка",
    starting: "Запуск {app}",
    firstLaunch: "Первый запуск может занять некоторое время.",
    stalled: "Запуск занимает больше времени, чем обычно",
    stillLoading: "Загрузка продолжается. Можно подождать: приложение откроется автоматически, когда будет готово."
  },
  pt: {
    checkForUpdates: "Verificar atualizações…",
    update: "Atualizar",
    updateLabel: "Atualização do {app}",
    latest: "Você está na versão mais recente",
    notes: "Novidades",
    noNotes: "Não há notas para esta versão.",
    details: "Ver detalhes",
    restarting: "Reiniciando…",
    install: "Reiniciar e instalar",
    ok: "OK",
    retry: "Tentar novamente",
    close: "Fechar",
    ignore: "Ignorar",
    current: "Versão atual v{version}",
    about: "Sobre o {app}",
    switchVersion: "Trocar versão",
    bundled: "incluído",
    harnessHint: "Sobre a versão do Harness",
    harnessUpdated: "O Harness é atualizado com o {app}.",
    loadingVersions: "Carregando versões…",
    versionsError: "Não foi possível carregar as versões",
    rollback: "Voltar à versão anterior",
    noOlder: "Não há versões anteriores disponíveis",
    downgradeConfirm: "Será instalada a versão {version} (atual: {current}). A versão anterior não migra dados de versões mais recentes e pode ser incompatível com as configurações. Continuar?",
    actionFailed: "A atualização falhou. Tente novamente.",
    serviceUnavailable: "O serviço de atualização está indisponível",
    unknown: "Desconhecida",
    desktopVersion: "Versão do {app}: {version}",
    harnessVersion: "Versão do Harness incluída: {version}",
    checking: "Verificando atualizações",
    currently: "Versão atual v{version}",
    available: "Nova versão {version} disponível",
    readyDownload: "{version} está pronta para baixar.",
    downloading: "Baixando atualização",
    ready: "Atualização pronta",
    nextLaunch: "{version} será aplicada na próxima inicialização.",
    upToDate: "Atualizado",
    unsupported: "Atualizações automáticas indisponíveis",
    website: "Baixe novas versões pelo site.",
    failed: "Falha na atualização",
    unable: "Não foi possível verificar ou baixar atualizações.",
    downgrading: "Voltando para {version}",
    rollingBack: "Voltando de v{current} para {version}",
    downgradeReady: "A versão anterior {version} está pronta para instalar",
    preparingDowngrade: "Preparando retorno para {version}",
    askUpdate: "{app}{version} está disponível. Atualizar agora?",
    downloaded: "{app}{version} está pronto para instalar",
    appLatest: "O {app} está atualizado",
    buildUnsupported: "Esta compilação não oferece atualizações automáticas",
    applicationMenu: "Menu do aplicativo",
    application: "Aplicativo",
    edit: "Editar",
    starting: "Iniciando {app}",
    firstLaunch: "A primeira inicialização pode levar um momento.",
    stalled: "A inicialização está demorando mais que o normal",
    stillLoading: "Ainda carregando. Você pode aguardar; o aplicativo continuará automaticamente quando estiver pronto."
  }
};
function updateText(locale2, key, values = {}) {
  return messages[locale2][key].replace(/\{(\w+)\}/g, (token, name) => String(values[name] ?? (name === "app" ? "DSH Desktop" : token)));
}
function renderUpdateNotes(container, source) {
  const doc = container.ownerDocument;
  let list;
  for (const line of source.replace(/\r\n?/g, "\n").split("\n")) {
    const item = /^\s*(?:([-+*])|([0-9]+)[.)])\s+(.+)$/.exec(line);
    if (item) {
      const tag = item[2] ? "ol" : "ul";
      if (!list || list.localName !== tag) {
        list = doc.createElement(tag);
        if (item[2]) list.setAttribute("start", item[2]);
        container.appendChild(list);
      }
      const node2 = doc.createElement("li");
      appendInline(node2, item[3] ?? "");
      list.appendChild(node2);
      continue;
    }
    list = void 0;
    if (!line.trim()) continue;
    const heading = /^#{1,6}\s+(.+)$/.exec(line);
    const node = doc.createElement(heading ? "h3" : "p");
    appendInline(node, heading?.[1] ?? line);
    container.appendChild(node);
  }
}
function appendInline(container, text) {
  const tokens = /(`[^`]+`|\*\*[^*]+\*\*)/g;
  let offset = 0;
  for (const match of text.matchAll(tokens)) {
    const index = match.index ?? 0;
    container.appendChild(container.ownerDocument.createTextNode(text.slice(offset, index)));
    const code = match[0].startsWith("`");
    const node = container.ownerDocument.createElement(code ? "code" : "strong");
    node.textContent = match[0].slice(code ? 1 : 2, code ? -1 : -2);
    container.appendChild(node);
    offset = index + match[0].length;
  }
  container.appendChild(container.ownerDocument.createTextNode(text.slice(offset)));
}
function popupReleaseNotes(value, locale2) {
  if (!value) return void 0;
  try {
    const parsed = JSON.parse(value);
    if (parsed && typeof parsed === "object" && "schema" in parsed && parsed.schema === "dsh-popup-notes-v1") {
      if (!("zh" in parsed) || !("en" in parsed) || typeof parsed.zh !== "string" || typeof parsed.en !== "string") return void 0;
      const selected = locale2 === "zh" ? parsed.zh : parsed.en;
      return selected.trim().slice(0, 7e3) || void 0;
    }
  } catch {
  }
  return value;
}
const UPDATE_ACTION_FAILED = "dsh-desktop:update-action-failed";
function shouldShowUpdate(status, allowManualPresentation = true) {
  if (["available", "downloading", "downloaded"].includes(status.phase)) return true;
  return allowManualPresentation && status.manual && ["checking", "up-to-date", "error", "unsupported"].includes(status.phase);
}
function isUpdateDismissed(status, dismissedVersion2, dismissedTransientPhase2 = null) {
  if (status.availableVersion) return status.availableVersion === dismissedVersion2;
  return status.phase === dismissedTransientPhase2;
}
function isNewManualPresentation(status, previous, delivery = "event") {
  if (delivery === "snapshot") return false;
  if (!status.manual) return false;
  if (!previous) return true;
  if (status.presentationId !== void 0) return status.presentationId !== previous.presentationId;
  return status.phase === "checking" && previous.phase !== "checking";
}
function updateHeadline(status, locale2) {
  const t2 = (key, values = {}) => updateText(locale2, key, values);
  const version = status.availableVersion ? `v${status.availableVersion}` : "";
  if (status.downgrade && status.availableVersion) return { title: t2("downgrading", { version }), description: t2("rollingBack", { current: status.currentVersion, version }) };
  switch (status.phase) {
    case "checking":
      return { title: t2("checking"), description: t2("currently", { version: status.currentVersion }) };
    case "available":
      return { title: t2("available", { version }), description: t2("readyDownload", { version }) };
    case "downloading":
      return { title: t2("downloading"), description: `${version} · ${Math.round(status.percent ?? 0)}%` };
    case "downloaded":
      return { title: t2("ready"), description: t2("nextLaunch", { version }) };
    case "up-to-date":
      return { title: t2("upToDate"), description: t2("currently", { version: status.currentVersion }) };
    case "unsupported":
      return { title: t2("unsupported"), description: t2("website") };
    case "error":
      return { title: t2("failed"), description: t2("unable") };
    case "idle":
      return { title: "", description: "" };
  }
}
function comparePreloadVersions(a, b) {
  const parse = (value) => {
    const [core = "", ...pre] = value.trim().split("-");
    const nums = core.split(".").map((part) => Number.parseInt(part, 10) || 0);
    while (nums.length < 3) nums.push(0);
    return [nums, pre.join("-")];
  };
  const [an, ap] = parse(a);
  const [bn, bp] = parse(b);
  for (let i = 0; i < 3; i += 1) {
    if ((an[i] ?? 0) !== (bn[i] ?? 0)) return (an[i] ?? 0) - (bn[i] ?? 0);
  }
  return comparePrerelease(ap, bp);
}
function comparePrerelease(left, right) {
  if (left === right) return 0;
  if (!left) return 1;
  if (!right) return -1;
  const l = left.split(".");
  const r = right.split(".");
  const length = Math.max(l.length, r.length);
  for (let i = 0; i < length; i += 1) {
    const x = l[i];
    const y = r[i];
    if (x === void 0) return -1;
    if (y === void 0) return 1;
    if (x === y) continue;
    const xn = /^\d+$/.test(x);
    const yn = /^\d+$/.test(y);
    if (xn && yn) {
      const nx = x.replace(/^0+/, "") || "0";
      const ny = y.replace(/^0+/, "") || "0";
      if (nx.length !== ny.length) return nx.length < ny.length ? -1 : 1;
      if (nx !== ny) return nx < ny ? -1 : 1;
      continue;
    }
    if (xn) return -1;
    if (yn) return 1;
    if (x < y) return -1;
    if (x > y) return 1;
  }
  return 0;
}
function rollbackReleases(releases, currentVersion) {
  return releases.filter((release) => comparePreloadVersions(release.version, currentVersion) < 0).sort((a, b) => comparePreloadVersions(b.version, a.version));
}
function rollbackEmptyMessage(locale2) {
  return updateText(locale2, "noOlder");
}
function presentedUpdateMessage(message, locale2) {
  if (message === UPDATE_ACTION_FAILED) return updateText(locale2, "actionFailed");
  if (message === "Desktop update service is unavailable") return updateText(locale2, "serviceUnavailable");
  if (message === "Updates are available in installed macOS and Windows builds." || message === "Update checks are only available in installed macOS and Windows builds.") return updateText(locale2, "buildUnsupported");
  if (message === "Selected version is not in the release history" || message === "在更新源未找到该版本") return updateText(locale2, "versionsError");
  if (message === "Update archive does not match the selected version" || message === "downloaded-version-mismatch" || message === "downloaded-update-changed-during-install" || message === "updater-not-initialized") return updateText(locale2, "actionFailed");
  return message;
}
const brandMark = '<svg width="1000" height="1000" viewBox="0 0 1000 1000" fill="none" xmlns="http://www.w3.org/2000/svg">\n<path d="M478.318 218C605.318 218 683.318 287 687.318 404L691.318 472C693.318 525 697.319 556 726.318 574C746.318 587 774.318 585 790.318 562C799.318 550 802.318 539 792.318 534C747.319 513 727.318 472 738.318 428C739.652 420 742.652 418.667 747.318 424C774.318 450 815.318 460 831.318 501C855.318 457 898.318 456 930.318 436C936.318 431.333 939.318 433.333 939.318 442C938.318 496 903.318 535 850.318 547C841.318 570 833.318 592 819.318 622C773.318 723 661.318 782 491.318 782H294.318C161.319 782 74.3183 714 53.3184 592C41.3184 526 38.3184 433 50.3184 375C70.3184 277 113.82 218 234.32 218H478.318ZM571.82 350.5C469.82 333.5 277.82 329.5 164.82 350.5C138.82 355.5 114.318 379 110.318 404C100.318 451 102.318 551 124.318 596C155.318 660 214.319 697 315.318 705C324.318 678 346.319 662 376.318 662C404.318 662 427.318 678 435.318 705C493.318 699 526.318 680 562.318 652C621.318 606 633.749 527.103 633.749 424C633.749 385.144 604.82 355.5 571.82 350.5ZM179.32 264C167.722 264 158.32 273.402 158.32 285C158.32 296.598 167.722 306 179.32 306C190.918 306 200.32 296.598 200.32 285C200.32 273.402 190.918 264 179.32 264ZM245.551 264C233.953 264 224.551 273.402 224.551 285C224.551 296.598 233.953 306 245.551 306C257.149 306 266.551 296.598 266.551 285C266.551 273.402 257.149 264 245.551 264ZM311.782 264C300.184 264 290.782 273.402 290.782 285C290.782 296.598 300.184 306 311.782 306C323.38 306 332.782 296.598 332.782 285C332.782 273.402 323.38 264 311.782 264Z" fill="black"/>\n</svg>\n';
const NOTICE_SELECTOR = "[data-dsh-workbench-notice]";
function watchWorkbenchNoticePriority(document2, onChange) {
  const root = document2.body;
  const Observer = document2.defaultView?.MutationObserver;
  if (!root || !Observer) return () => {
  };
  const notices = new Set(root.querySelectorAll(NOTICE_SELECTOR));
  let active = notices.size > 0;
  onChange(active);
  const observer = new Observer((records) => {
    for (const record of records) {
      if (record.type === "attributes") {
        const element2 = record.target;
        if (element2.matches(NOTICE_SELECTOR)) notices.add(element2);
        else notices.delete(element2);
        continue;
      }
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1) continue;
        const element2 = node;
        if (element2.matches(NOTICE_SELECTOR)) notices.add(element2);
        for (const notice of element2.querySelectorAll(NOTICE_SELECTOR)) notices.add(notice);
      }
    }
    for (const notice of notices) if (!root.contains(notice)) notices.delete(notice);
    const next = notices.size > 0;
    if (next === active) return;
    active = next;
    onChange(next);
  });
  observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-dsh-workbench-notice"] });
  return () => observer.disconnect();
}
const t = (key, values = {}) => updateText(locale, key, { app: preloadProductName(process.argv), ...values });
const ROOT_ID = "dsh-desktop-update-root";
let locale = "en";
let detailOpen = false;
let previousFocus = null;
let host;
let content;
let currentStatus;
let dismissedVersion = null;
let dismissedPresentationId;
let dismissedTransientPhase = null;
let installing = false;
let accepting = false;
let versionPickerOpen = false;
let versionPickerLoading = false;
let versionPickerError = false;
let versionPickerList = null;
let installingVersion = null;
const ABOUT_ROOT_ID = "dsh-desktop-about-root";
let aboutHost = null;
let aboutShadow = null;
let aboutOpen = false;
let aboutInfo = null;
let receivedStatusEvent = false;
let themeObserver;
let workbenchNoticeActive = false;
let stopNoticePriorityWatch;
const THEME_PROPERTIES = [
  "--dsw-alias-label-primary",
  "--dsw-alias-label-secondary",
  "--dsw-alias-label-primary-inverted",
  "--dsw-alias-bg-layer-1",
  "--dsw-alias-bg-layer-2",
  "--dsw-alias-border-l2",
  "--dsw-alias-button-primary-fill",
  "--dsw-alias-button-primary-hover",
  "--dsw-alias-interactive-bg-hover"
];
function mount() {
  if (document.getElementById(ROOT_ID)) return;
  host = document.createElement("div");
  host.id = ROOT_ID;
  host.style.cssText = [
    "position:fixed",
    "pointer-events:none",
    "z-index:2147483646",
    "display:none",
    "width:min(520px,calc(100vw - 40px))",
    'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif'
  ].join(";");
  const shadow = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = styles;
  content = document.createElement("div");
  shadow.append(style, content);
  document.documentElement.appendChild(host);
  render();
}
function applyStatus(status, delivery = "event") {
  const statusLocale = desktopLocale(status.locale);
  if (statusLocale) locale = statusLocale;
  if (!status.manual && status.phase === "checking") detailOpen = false;
  if (isNewManualPresentation(status, currentStatus, delivery)) {
    dismissedPresentationId = void 0;
    dismissedVersion = null;
    dismissedTransientPhase = null;
    detailOpen = true;
    closeAbout();
  }
  const failedActiveUpdate = delivery === "event" && status.phase === "error" && (accepting || installing || currentStatus?.phase === "downloading" || currentStatus?.phase === "downloaded");
  if (failedActiveUpdate) {
    dismissedPresentationId = void 0;
    dismissedVersion = null;
    dismissedTransientPhase = null;
    detailOpen = true;
    closeAbout();
  }
  if (status.phase === "idle") detailOpen = false;
  currentStatus = status;
  if (host) {
    host.dataset.updatePhase = status.phase;
    host.dataset.updateManual = String(status.manual);
  }
  if (status.phase === "error") installing = false;
  if (["error", "downloading", "downloaded", "up-to-date"].includes(status.phase)) {
    installingVersion = null;
  }
  if (status.phase !== "available") accepting = false;
  render();
}
function render() {
  if (!host || !content || !currentStatus) return;
  if (
    // Defer only passive release offers. Manual checks, active downloads and
    // actionable update errors must remain available while a workbench is broken.
    workbenchNoticeActive && !detailOpen && !currentStatus.manual && currentStatus.phase === "available" || !shouldShowUpdate(currentStatus, detailOpen) && !(detailOpen && currentStatus.phase === "error") || currentStatus.manual && currentStatus.presentationId !== void 0 && currentStatus.presentationId === dismissedPresentationId || isUpdateDismissed(currentStatus, dismissedVersion, dismissedTransientPhase)
  ) {
    host.style.display = "none";
    host.removeAttribute("data-dsh-update-corner-visible");
    content.replaceChildren();
    return;
  }
  host.style.display = "block";
  const centered = detailOpen;
  const status = !centered && accepting && currentStatus.phase === "available" ? { ...currentStatus, phase: "downloading", percent: 0 } : currentStatus;
  const releaseNotes = popupReleaseNotes(status.releaseNotes, locale);
  host.toggleAttribute("data-dsh-update-corner-visible", !centered);
  host.style.left = centered ? "50%" : "auto";
  host.style.top = centered ? "50%" : "auto";
  host.style.right = centered ? "auto" : "20px";
  host.style.bottom = centered ? "auto" : "20px";
  host.style.transform = centered ? "translate(-50%, -50%)" : "none";
  host.style.width = centered ? "min(340px,calc(100vw - 40px))" : "min(520px,calc(100vw - 40px))";
  const card = element("aside", centered ? "card centered" : "card notification");
  card.setAttribute("role", centered ? "dialog" : "status");
  if (centered) card.setAttribute("aria-modal", "false");
  card.setAttribute("aria-live", "polite");
  card.setAttribute("aria-label", t("updateLabel"));
  const row = element("div", "row");
  const badge = appIcon();
  badge.setAttribute("aria-hidden", "true");
  if (status.phase === "checking") badge.appendChild(element("span", "spinner"));
  row.appendChild(badge);
  const headline = updateHeadline(status, locale);
  const body = element("div", "body");
  const title = element("p", "title");
  title.textContent = status.phase === "up-to-date" ? `${preloadProductName(process.argv)} v${status.currentVersion}` : headline.title;
  body.appendChild(title);
  row.appendChild(body);
  const description = element("p", "description");
  const failureText = presentedUpdateMessage(status.message, locale);
  description.textContent = status.phase === "error" && failureText ? failureText : status.phase === "up-to-date" ? t("latest") : !centered && status.phase === "available" ? releaseNotes?.split("\n").find((line) => line.trim()) || headline.description : headline.description;
  if (description.textContent) body.appendChild(description);
  if (centered && status.phase === "available") {
    const label = element("p", "notes-label");
    label.textContent = t("notes");
    const notes = element("div", "release-notes");
    notes.tabIndex = 0;
    notes.setAttribute("role", "region");
    notes.setAttribute("aria-label", label.textContent);
    renderUpdateNotes(notes, releaseNotes || t("noNotes"));
    body.append(label, notes);
  }
  if (!centered && status.phase === "available") {
    const details = button(t("details"), "details");
    details.addEventListener("click", () => {
      detailOpen = true;
      render();
    });
    body.appendChild(details);
  }
  if (status.phase === "downloading") {
    const progress = element("div", "progress");
    progress.setAttribute("role", "progressbar");
    progress.setAttribute("aria-valuemin", "0");
    progress.setAttribute("aria-valuemax", "100");
    progress.setAttribute("aria-valuenow", String(Math.round(status.percent ?? 0)));
    const value = element("div", "progressValue");
    value.style.width = `${status.percent ?? 0}%`;
    progress.appendChild(value);
    body.appendChild(progress);
  }
  if (status.phase === "available") {
    const actions = element("div", "actions");
    const accept = button(t("update"), "primary");
    accept.disabled = accepting;
    accept.addEventListener("click", () => {
      accepting = true;
      if (detailOpen) {
        detailOpen = false;
        const restore = previousFocus;
        previousFocus = null;
        restore?.focus();
      }
      render();
      void electron.ipcRenderer.invoke("updates:download").catch((error) => {
        accepting = false;
        showActionError(error);
        console.error("[updater] unable to download update", error);
        render();
      });
    });
    if (!centered) actions.appendChild(skipButton(status));
    actions.appendChild(accept);
    if (centered) body.appendChild(actions);
    else row.appendChild(actions);
  }
  if (status.phase === "downloading") {
    const actions = element("div", "actions");
    if (!centered) actions.appendChild(skipButton(status));
    if (centered) body.appendChild(actions);
    else row.appendChild(actions);
  }
  if (status.phase === "downloaded") {
    const actions = element("div", "actions");
    const install = button(
      t(installing ? "restarting" : "install"),
      "primary"
    );
    install.disabled = installing;
    install.addEventListener("click", () => {
      installing = true;
      render();
      void electron.ipcRenderer.invoke("updates:install").catch((error) => {
        installing = false;
        showActionError(error);
        console.error("[updater] unable to install update", error);
        render();
      });
    });
    actions.appendChild(install);
    if (!centered) actions.appendChild(skipButton(status));
    if (centered) body.appendChild(actions);
    else row.appendChild(actions);
  }
  if (centered && ["up-to-date", "error", "unsupported"].includes(status.phase)) {
    const confirm = button(t("ok"), "primary confirm");
    confirm.addEventListener("click", dismissCurrent);
    if (status.phase === "error") {
      const retry = button(t("retry"), "primary confirm");
      retry.addEventListener("click", () => {
        void electron.ipcRenderer.invoke("updates:check").catch((error) => console.error("[updater] unable to retry update", error));
      });
      body.appendChild(retry);
    }
    body.appendChild(confirm);
  }
  if (centered && status.availableVersion) {
    const current = element("p", "current-version");
    current.textContent = t("current", { version: status.currentVersion });
    body.appendChild(current);
  }
  card.appendChild(row);
  if (centered) card.appendChild(closeButton(t("close"), dismissCurrent));
  const wasVisible = content.childElementCount > 0;
  const root = content.getRootNode();
  const focused = root instanceof ShadowRoot ? root.activeElement : null;
  const focusedInside = focused instanceof HTMLElement && content.contains(focused);
  const focusedButtonClass = focused instanceof HTMLElement && focused.tagName === "BUTTON" && !focused.classList.contains("dialog-close") ? focused.className : "";
  content.replaceChildren(card);
  if (focusedButtonClass) {
    Array.from(card.querySelectorAll("button")).find((node) => node.className === focusedButtonClass)?.focus();
  } else if (centered && (!wasVisible || focusedInside)) {
    if (!wasVisible) previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    focusDialog(card);
  }
}
function skipButton(status) {
  const skip = button(t("ignore"), "secondary");
  skip.addEventListener("click", () => {
    const version = status.availableVersion;
    if (!version) return;
    dismissCurrent();
    void electron.ipcRenderer.invoke("updates:skip", version).catch((error) => {
      console.error("[updater] unable to skip update", error);
    });
  });
  return skip;
}
function loadVersionList(onDone) {
  versionPickerLoading = true;
  versionPickerError = false;
  if (onDone) onDone();
  void electron.ipcRenderer.invoke("updates:list-versions").then((releases) => {
    versionPickerList = Array.isArray(releases) ? releases : [];
  }).catch((error) => {
    console.error("[updater] unable to list versions", error);
    versionPickerError = true;
    versionPickerList = null;
  }).finally(() => {
    versionPickerLoading = false;
    if (onDone) onDone();
  });
}
function mountAbout() {
  if (document.getElementById(ABOUT_ROOT_ID)) return;
  aboutHost = document.createElement("div");
  aboutHost.id = ABOUT_ROOT_ID;
  aboutHost.style.cssText = [
    "position:fixed",
    "left:50%",
    "top:50%",
    "transform:translate(-50%,-50%)",
    "width:min(340px,calc(100vw - 40px))",
    "z-index:2147483647",
    "display:none",
    "align-items:center",
    "justify-content:center",
    'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif'
  ].join(";");
  aboutShadow = aboutHost.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = aboutStyles;
  aboutShadow.appendChild(style);
  document.documentElement.appendChild(aboutHost);
  renderAbout();
}
function renderAbout() {
  if (!aboutHost || !aboutShadow) return;
  if (!aboutOpen || !aboutInfo) {
    aboutHost.style.display = "none";
    const existing = aboutShadow.querySelector(".about-overlay");
    if (existing) existing.remove();
    return;
  }
  aboutHost.style.display = "flex";
  const info = aboutInfo;
  const a = (key) => updateText(info.locale, key, { app: preloadProductName(process.argv) });
  const currentVer = info.desktopVersion;
  let overlay = aboutShadow.querySelector(".about-overlay");
  if (!overlay) {
    overlay = element("div", "about-overlay");
    overlay.addEventListener("click", (event) => {
      if (event.target === overlay) {
        aboutOpen = false;
        versionPickerOpen = false;
        renderAbout();
      }
    });
    aboutShadow.appendChild(overlay);
  }
  const card = element("div", "about-card");
  card.tabIndex = -1;
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-modal", "false");
  card.setAttribute("aria-label", a("about"));
  const header = element("div", "about-header");
  header.appendChild(appIcon());
  header.appendChild(closeButton(a("close"), closeAbout));
  const switcher = element("div", "switcher");
  const selectVersionBtn = button(a("switchVersion"), "version-switch");
  const switchIcon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  switchIcon.setAttribute("viewBox", "0 0 24 24");
  switchIcon.setAttribute("aria-hidden", "true");
  switchIcon.setAttribute("focusable", "false");
  switchIcon.classList.add("version-switch-icon");
  const switchArrows = document.createElementNS("http://www.w3.org/2000/svg", "path");
  switchArrows.setAttribute("d", "M3 8h18l-6-6M21 16H3l6 6");
  switchIcon.appendChild(switchArrows);
  selectVersionBtn.prepend(switchIcon);
  selectVersionBtn.setAttribute("aria-expanded", String(versionPickerOpen));
  selectVersionBtn.setAttribute("aria-controls", "desktop-version-list");
  selectVersionBtn.addEventListener("click", () => {
    versionPickerOpen = !versionPickerOpen;
    if (versionPickerOpen && versionPickerList === null && !versionPickerLoading) loadVersionList(renderAbout);
    renderAbout();
    aboutShadow?.querySelector(".version-switch")?.focus();
  });
  switcher.appendChild(selectVersionBtn);
  header.appendChild(switcher);
  card.appendChild(header);
  const title = element("h2", "about-title");
  title.textContent = preloadProductName(process.argv);
  card.appendChild(title);
  const version = element("p", "about-line");
  version.textContent = `v${info.desktopVersion} (${a("bundled")} Harness ${info.harnessVersion ?? a("unknown")}`;
  const hint = button("", "info");
  hint.innerHTML = '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true"><circle cx="10" cy="10" r="7" stroke="currentColor"/><path d="M10 9v5M10 6v1" stroke="currentColor" stroke-width="1.5"/></svg>';
  hint.setAttribute("aria-label", a("harnessHint"));
  const tooltip = element("span", "tooltip");
  tooltip.id = "harness-version-hint";
  tooltip.setAttribute("role", "tooltip");
  tooltip.textContent = a("harnessUpdated");
  hint.setAttribute("aria-describedby", tooltip.id);
  hint.appendChild(tooltip);
  version.append(hint, document.createTextNode(")"));
  card.appendChild(version);
  const confirm = button(a("ok"), "primary confirm");
  confirm.addEventListener("click", closeAbout);
  card.appendChild(confirm);
  if (versionPickerOpen) {
    const pickerContainer = element("div", "version-picker-container");
    pickerContainer.id = "desktop-version-list";
    if (versionPickerLoading) {
      const line = element("p", "version-status-text");
      line.textContent = a("loadingVersions");
      pickerContainer.appendChild(line);
    } else if (versionPickerError) {
      const line = element("p", "version-status-text");
      line.textContent = a("versionsError");
      pickerContainer.appendChild(line);
    } else {
      const older = rollbackReleases(versionPickerList || [], currentVer);
      if (older.length > 0) {
        appendAboutVersionGroup(pickerContainer, a("rollback"), older, currentVer, info.locale);
      } else {
        const line = element("p", "version-status-text");
        line.textContent = rollbackEmptyMessage(info.locale);
        pickerContainer.appendChild(line);
      }
    }
    switcher.appendChild(pickerContainer);
  }
  const firstOpen = !overlay.childElementCount;
  overlay.replaceChildren(card);
  if (firstOpen) card.focus();
}
function appendAboutVersionGroup(container, heading, releases, currentVersion, selectedLocale) {
  if (releases.length === 0) return;
  const group = element("div", "version-group");
  const label = element("p", "version-group-title");
  label.textContent = heading;
  group.appendChild(label);
  const buttonsRow = element("div", "version-buttons");
  for (const release of releases.slice(0, 12)) {
    const pick = button(`v${release.version}`, "version-tag-btn");
    pick.disabled = installingVersion !== null;
    pick.addEventListener("click", () => {
      selectVersionFromAbout(release, currentVersion, selectedLocale);
    });
    buttonsRow.appendChild(pick);
  }
  group.appendChild(buttonsRow);
  container.appendChild(group);
}
function selectVersionFromAbout(release, currentVersion, selectedLocale) {
  if (comparePreloadVersions(release.version, currentVersion) >= 0) return;
  const message = updateText(selectedLocale, "downgradeConfirm", { version: release.version, current: currentVersion });
  if (!window.confirm(message)) return;
  installingVersion = release.version;
  aboutOpen = false;
  versionPickerOpen = false;
  renderAbout();
  void electron.ipcRenderer.invoke("updates:install-version", release.version).catch((error) => {
    installingVersion = null;
    showActionError(error);
    console.error("[updater] unable to install version", error);
  });
}
function dismissCurrent() {
  if (!currentStatus || installing || accepting) return;
  detailOpen = false;
  dismissedPresentationId = currentStatus.presentationId;
  previousFocus?.focus();
  if (currentStatus.availableVersion) {
    dismissedVersion = currentStatus.availableVersion;
  } else {
    dismissedTransientPhase = currentStatus.phase;
  }
  render();
}
function showActionError(error) {
  if (!currentStatus) return;
  detailOpen = true;
  applyStatus({ ...currentStatus, phase: "error", message: error instanceof Error ? error.message : UPDATE_ACTION_FAILED });
}
function element(tag, className) {
  const node = document.createElement(tag);
  node.className = className;
  return node;
}
function button(label, className) {
  const node = element("button", className);
  node.type = "button";
  node.textContent = label;
  return node;
}
function focusDialog(card) {
  card.tabIndex = -1;
  card.focus();
}
function closeButton(label, onClick) {
  const node = button("×", "dialog-close");
  node.setAttribute("aria-label", label);
  node.addEventListener("click", (event) => {
    event.stopPropagation();
    onClick();
  });
  return node;
}
const styles = `
  :host { color-scheme: light; }
  * { box-sizing: border-box; }
  .card, .about-card { position:relative; pointer-events:auto; width:100%; color:var(--dsw-alias-label-primary,#202124); background:var(--dsw-alias-bg-layer-1,#fff); border:1px solid var(--dsw-alias-border-l2,#e5e7eb); border-radius:16px; padding:24px; box-shadow:0 8px 24px rgba(0,0,0,.12); max-height:calc(100vh - 48px); overflow:auto; overflow-wrap:anywhere; }
  .row { display:flex; gap:12px; align-items:center; }
  .body { min-width:0; flex:1; }
  .centered .row { display:block; }
  .app-icon { display:inline-flex; width:56px; height:56px; padding:6px; background:#0d1716; color:#fff; border-radius:12px; flex:none; position:relative; }
  .app-icon svg { width:100%; height:100%; }
  .app-icon svg path { fill:currentColor; }
  .notification { padding:16px; }
  .notification .app-icon { width:40px; height:40px; border-radius:9px; }
  .title,.about-title { margin:16px 0 8px; font-size:18px; line-height:26px; font-weight:600; }
  .notification .title { margin:0; font-size:14px; line-height:20px; }
  .description,.about-line,.release-notes,.notes-label,.current-version { margin:8px 0; font-size:13px; line-height:20px; color:var(--dsw-alias-label-secondary,#666b73); }
  .release-notes { max-height:min(280px,35vh); overflow:auto; overflow-wrap:anywhere; padding-right:4px; overscroll-behavior:contain; }
  .release-notes p { margin:0 0 8px; white-space:pre-wrap; }
  .release-notes h3 { margin:16px 0 8px; font-size:13px; color:var(--dsw-alias-label-primary,inherit); }
  .release-notes ul,.release-notes ol { margin:8px 0 12px; padding-left:22px; }
  .release-notes li { margin:5px 0; padding-left:2px; }
  .release-notes code { font-size:12px; padding:1px 4px; border-radius:4px; background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.12)); }
  .release-notes > :first-child { margin-top:0; }
  .release-notes > :last-child { margin-bottom:0; }
  .card,.release-notes,.version-picker-container { scrollbar-width:thin; scrollbar-color:var(--dsw-alias-border-l2,#b4b7be) transparent; }
  :is(.card,.release-notes,.version-picker-container)::-webkit-scrollbar { width:6px; height:6px; }
  :is(.card,.release-notes,.version-picker-container)::-webkit-scrollbar-track { background:transparent; }
  :is(.card,.release-notes,.version-picker-container)::-webkit-scrollbar-thumb { background:var(--dsw-alias-border-l2,#b4b7be); border-radius:999px; }
  :is(.card,.release-notes,.version-picker-container)::-webkit-scrollbar-thumb:hover { background:var(--dsw-alias-label-secondary,#888d96); }
  /* Hide only the visual scrollbar; preserve wheel, touch and keyboard scrolling. */
  .release-notes { scrollbar-width:none; }
  .release-notes::-webkit-scrollbar { display:none; width:0; height:0; }
  .release-notes:focus-visible { outline:2px solid var(--dsw-alias-label-secondary,#888d96); outline-offset:3px; border-radius:4px; }
  .notes-label { margin-top:24px; }
  .current-version { text-align:center; font-size:12px; margin:14px 0 0; }
  button { appearance:none; border:0; font:inherit; cursor:pointer; border-radius:6px; min-height:32px; }
  button:focus-visible { outline:2px solid var(--dsw-alias-label-primary,#202124); outline-offset:3px; }
  button:disabled { cursor:default; opacity:.55; }
  .primary { background:var(--dsw-alias-button-primary-fill,#000); color:var(--dsw-alias-label-primary-inverted,#fff); font-size:14px; padding:8px 16px; }
  .primary:hover:not(:disabled) { background:var(--dsw-alias-button-primary-hover,#34363b); }
  .secondary,.details,.version-switch { color:var(--dsw-alias-label-secondary,#666b73); background:transparent; padding:4px 8px; font-size:13px; }
  .details { color:var(--dsw-alias-label-primary,#202124); padding-left:0; text-decoration:underline; text-underline-offset:3px; }
  .version-switch { display:inline-flex; align-items:center; gap:8px; }
  .version-switch-icon { width:18px; height:18px; flex:none; fill:none; stroke:currentColor; stroke-width:1.6; stroke-linecap:round; stroke-linejoin:round; }
  .secondary:hover,.details:hover,.version-switch:hover { background:var(--dsw-alias-interactive-bg-hover,#f0f2f5); }
  .actions { display:flex; gap:8px; margin-top:16px; }
  .centered .primary,.confirm { width:100%; }
  .confirm { margin-top:24px; }
  .notification .actions { margin:0; flex:none; align-items:center; }
  .notification .description { display:inline; font-size:12px; }
  .notification .details { display:inline; min-height:24px; font-size:12px; margin-left:4px; }
  .notification .body { overflow-wrap:anywhere; }
  .about-overlay { width:100%; }
  .about-card { overflow:visible; }
  .card:focus, .about-card:focus { outline:none; }
  @media (max-width:440px) { .notification .row { flex-wrap:wrap; } .notification .actions { margin-left:auto; } }
  .dialog-close { position:absolute; top:12px; right:12px; z-index:1; display:grid; place-items:center; width:28px; height:28px; min-height:28px; padding:0; background:transparent; color:var(--dsw-alias-label-secondary,#666b73); font-size:18px; line-height:1; }
  .dialog-close:hover:not(:disabled) { background:var(--dsw-alias-interactive-bg-hover,#f0f2f5); }
  .dialog-close:focus, .dialog-close:focus-visible { outline:none; }
  .about-header { display:flex; justify-content:space-between; align-items:flex-start; gap:12px; padding-right:36px; }
  .about-line { display:flex; align-items:center; flex-wrap:wrap; gap:3px; }
  .info { position:relative; background:transparent; padding:0 0 0 3px; margin-right:-3px; color:inherit; min-height:24px; }
  .tooltip { display:none; position:absolute; right:0; bottom:100%; width:220px; padding:8px 12px; font-size:12px; line-height:18px; background:var(--dsw-alias-bg-layer-2,#f0f2f5); color:var(--dsw-alias-label-primary,#202124); border-radius:8px; box-shadow:0 3px 12px rgba(0,0,0,.12); }
  .info:hover .tooltip,.info:focus .tooltip { display:block; }
  .switcher { position:relative; }
  .version-picker-container { position:absolute; right:0; top:100%; width:190px; max-height:min(180px,calc(100vh - 130px)); overflow:auto; padding:8px; background:var(--dsw-alias-bg-layer-1,#fff); color:var(--dsw-alias-label-primary,#202124); border:1px solid var(--dsw-alias-border-l2,#e5e7eb); border-radius:8px; box-shadow:0 4px 12px rgba(0,0,0,.12); z-index:1; }
  .version-group-title,.version-status-text { margin:6px; font-size:12px; line-height:18px; color:var(--dsw-alias-label-secondary,#666b73); }
  .version-tag-btn { display:block; width:100%; padding:6px 8px; text-align:left; background:transparent; color:inherit; font-size:13px; }
  .version-tag-btn:hover { background:var(--dsw-alias-interactive-bg-hover,#f0f2f5); }
  .progress { height:5px; background:var(--dsw-alias-bg-layer-2,#e5e7eb); border-radius:4px; overflow:hidden; margin:12px 0; }
  .progressValue { height:100%; background:var(--dsw-alias-button-primary-fill,#000); }
  .spinner { position:absolute; inset:16px; border:2px solid #fff; border-top-color:transparent; border-radius:50%; animation:spin .75s linear infinite; }
  @keyframes spin { to { transform:rotate(360deg); } }
  :host([data-dsh-theme="dark"]) :is(.card,.about-card,.version-picker-container) { background:var(--dsw-alias-bg-layer-1,#1f2023); color:var(--dsw-alias-label-primary,#f3f4f6); border-color:var(--dsw-alias-border-l2,#41434a); }
  :host([data-dsh-theme="dark"]) :is(.description,.about-line,.release-notes,.notes-label,.current-version,.secondary,.version-switch,.version-group-title,.version-status-text) { color:var(--dsw-alias-label-secondary,#a9adb5); }
  :host([data-dsh-theme="dark"]) .tooltip { background:var(--dsw-alias-bg-layer-2,#34363b); color:var(--dsw-alias-label-primary,#f3f4f6); }
  :host([data-dsh-theme="dark"]) .primary { background:var(--dsw-alias-button-primary-fill,#f9fafb); color:var(--dsw-alias-label-primary-inverted,#191b1f); }
  :host([data-dsh-theme="dark"]) .primary:hover:not(:disabled) { background:var(--dsw-alias-button-primary-hover,#e6e8eb); }
  :host([data-dsh-theme="dark"]) button:focus-visible { outline-color:var(--dsw-alias-label-primary,#f3f4f6); }
  :host([data-dsh-theme="dark"]) .details { color:var(--dsw-alias-label-primary,#f3f4f6); }
  :host([data-dsh-theme="dark"]) :is(.secondary,.details,.version-switch,.version-tag-btn,.dialog-close):hover { background:var(--dsw-alias-interactive-bg-hover,rgba(255, 255, 255, .12)); }
  :host([data-dsh-theme="dark"]) .progress { background:var(--dsw-alias-bg-layer-2,#34363b); }
  :host([data-dsh-theme="dark"]) .progressValue { background:var(--dsw-alias-button-primary-fill,#f9fafb); }
  @media (prefers-reduced-motion:reduce) { .spinner { animation:none; } }
`;
const aboutStyles = styles;
function appIcon() {
  const icon = element("span", "app-icon");
  icon.setAttribute("aria-hidden", "true");
  icon.innerHTML = brandMark;
  return icon;
}
function onUpdateStatus(_event, status) {
  receivedStatusEvent = true;
  applyStatus(status);
}
function onShowAbout(_event, info) {
  locale = desktopLocale(info.locale) ?? locale;
  if (detailOpen) dismissCurrent();
  previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  aboutInfo = { ...info, locale };
  aboutOpen = true;
  versionPickerOpen = false;
  renderAbout();
}
function onUiLocale(_event, next) {
  const resolved = desktopLocale(next);
  if (!resolved) return;
  locale = resolved;
  if (currentStatus) currentStatus = { ...currentStatus, locale: resolved };
  if (aboutInfo) aboutInfo = { ...aboutInfo, locale: resolved };
  render();
  renderAbout();
}
electron.ipcRenderer.on("updates:status-changed", onUpdateStatus);
electron.ipcRenderer.on("desktop:show-about", onShowAbout);
electron.ipcRenderer.on("desktop:ui-locale", onUiLocale);
function closeAbout() {
  aboutOpen = false;
  versionPickerOpen = false;
  renderAbout();
  previousFocus?.focus();
}
function onOutsidePointer(event) {
  const path = event.composedPath();
  if (aboutOpen && aboutHost && !path.includes(aboutHost)) closeAbout();
  if (detailOpen && host && host.style.display !== "none" && currentStatus && !path.includes(host)) dismissCurrent();
}
function onKeydown(event) {
  if (event.key !== "Escape") return;
  if (aboutOpen) closeAbout();
  else dismissCurrent();
}
window.addEventListener("pointerdown", onOutsidePointer);
window.addEventListener("keydown", onKeydown);
function themeHosts() {
  const nodes = [];
  if (host) nodes.push(host);
  if (aboutHost) nodes.push(aboutHost);
  return nodes;
}
function syncDesktopTheme() {
  const body = document.body;
  const theme = body?.hasAttribute("data-ds-dark-theme") ? "dark" : "light";
  const view = document.defaultView;
  const computed = body && view ? view.getComputedStyle(body) : null;
  const probe = body ? document.createElement("span") : null;
  if (body && probe) {
    probe.setAttribute("aria-hidden", "true");
    probe.style.cssText = "position:absolute;width:0;height:0;overflow:hidden;visibility:hidden;pointer-events:none";
    body.appendChild(probe);
  }
  try {
    for (const node of themeHosts()) {
      node.dataset.dshTheme = theme;
      node.style.setProperty("color-scheme", theme);
      for (const property of THEME_PROPERTIES) {
        const specified = computed?.getPropertyValue(property).trim() ?? "";
        if (!specified) {
          node.style.removeProperty(property);
          continue;
        }
        if (probe && view) probe.style.setProperty("background-color", `var(${property})`);
        const resolved = probe && view ? view.getComputedStyle(probe).backgroundColor.trim() : "";
        node.style.setProperty(property, resolved && !resolved.startsWith("var(") ? resolved : specified);
      }
    }
  } finally {
    probe?.remove();
  }
}
function watchDesktopTheme() {
  themeObserver?.disconnect();
  themeObserver = void 0;
  syncDesktopTheme();
  const body = document.body;
  const Observer = document.defaultView?.MutationObserver;
  if (!body || !Observer) return;
  themeObserver = new Observer(() => syncDesktopTheme());
  themeObserver.observe(body, {
    attributes: true,
    attributeFilter: ["data-ds-dark-theme", "class", "style"]
  });
}
function stopDesktopThemeWatch() {
  themeObserver?.disconnect();
  themeObserver = void 0;
}
window.addEventListener("unload", () => {
  stopDesktopThemeWatch();
  stopNoticePriorityWatch?.();
  window.removeEventListener("pointerdown", onOutsidePointer);
  window.removeEventListener("keydown", onKeydown);
  electron.ipcRenderer.removeListener("updates:status-changed", onUpdateStatus);
  electron.ipcRenderer.removeListener("desktop:show-about", onShowAbout);
  electron.ipcRenderer.removeListener("desktop:ui-locale", onUiLocale);
}, { once: true });
void electron.ipcRenderer.invoke("updates:status").then((status) => {
  if (!receivedStatusEvent) applyStatus(status, "snapshot");
}).catch((error) => console.warn("[updater] unable to read update status", error));
function mountDesktopUpdateUi() {
  mount();
  mountAbout();
  watchDesktopTheme();
  stopNoticePriorityWatch?.();
  stopNoticePriorityWatch = watchWorkbenchNoticePriority(document, (active) => {
    workbenchNoticeActive = active;
    render();
  });
}
const HOST_ATTRIBUTE = "data-dsh-windows-menu";
function mountWindowsMenuBar(options) {
  const { document: document2, ipcRenderer } = options;
  const existing = document2.querySelector(`[${HOST_ATTRIBUTE}]`);
  if (existing) return { dispose: () => existing.remove() };
  const host2 = document2.createElement("div");
  host2.setAttribute(HOST_ATTRIBUTE, "");
  const shadow = host2.attachShadow({ mode: "open" });
  const style = document2.createElement("style");
  style.textContent = `
    :host { position: fixed; top: 0; left: var(--dsh-windows-menu-start, 48px); z-index: 1100;
      height: var(--dsh-windows-titlebar-height, 40px); display: flex; align-items: center;
      font-family: var(--dsw-font-family, "Segoe UI", sans-serif); -webkit-app-region: no-drag; }
    :host([data-standalone]) { left: 12px; }
    [role=menubar] { display: flex; gap: 2px; }
    button { height: 28px; padding: 0 10px; border: 0; border-radius: 6px;
      background: transparent; color: var(--dsw-alias-label-secondary, #5f6368);
      font: inherit; font-size: 14px; cursor: default; }
    button:hover, button[aria-expanded=true] {
      background: var(--dsw-alias-interactive-bg-hover, rgba(32, 33, 36, .08));
      color: var(--dsw-alias-label-primary, #202124); }
    button:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, #4d6bfe); outline-offset: -2px; }
  `;
  const bar = document2.createElement("div");
  bar.setAttribute("role", "menubar");
  let restoreEditor = () => {
  };
  const rememberEditor = (event) => {
    const target = event.composedPath()[0];
    if (!(target instanceof HTMLElement) || target === host2 || shadow.contains(target)) return;
    if (!(target instanceof HTMLInputElement) && !(target instanceof HTMLTextAreaElement) && !target.matches('[contenteditable="true"]')) return;
    const input = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement ? target : void 0;
    const start = input?.selectionStart;
    const end = input?.selectionEnd;
    const selection = document2.getSelection();
    const ranges = selection === null ? [] : Array.from({ length: selection.rangeCount }, (_, index) => selection.getRangeAt(index).cloneRange());
    restoreEditor = () => {
      if (!target.isConnected) return;
      target.focus({ preventScroll: true });
      if (input !== void 0 && start != null && end != null) input.setSelectionRange(start, end);
      else if (selection !== null && ranges.length > 0) {
        selection.removeAllRanges();
        for (const range of ranges) selection.addRange(range);
      }
    };
  };
  document2.addEventListener("focusout", rememberEditor, true);
  const buttons = [];
  const createButton = (name, index) => {
    const button2 = document2.createElement("button");
    button2.type = "button";
    button2.dataset.menu = name;
    button2.setAttribute("role", "menuitem");
    button2.setAttribute("aria-haspopup", "menu");
    button2.setAttribute("aria-expanded", "false");
    button2.tabIndex = index === 0 ? 0 : -1;
    button2.addEventListener("pointerdown", (event) => event.preventDefault());
    button2.addEventListener("mousedown", (event) => event.preventDefault());
    const open = async () => {
      if (button2.getAttribute("aria-expanded") === "true") return;
      const rect = button2.getBoundingClientRect();
      button2.setAttribute("aria-expanded", "true");
      if (document2.activeElement === host2) restoreEditor();
      try {
        await ipcRenderer.invoke("desktop-titlebar:popup-menu", name, rect.left, rect.bottom);
      } catch (error) {
        console.error("[desktop-titlebar] caption menu failed", error);
      } finally {
        button2.setAttribute("aria-expanded", "false");
      }
    };
    button2.addEventListener("click", () => void open());
    button2.addEventListener("keydown", (event) => {
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        const next = buttons[index === 0 ? 1 : 0];
        if (!next) return;
        button2.tabIndex = -1;
        next.tabIndex = 0;
        next.focus();
      } else if (event.key === "ArrowDown") {
        event.preventDefault();
        void open();
      }
    });
    bar.append(button2);
    return button2;
  };
  buttons.push(createButton("application", 0), createButton("edit", 1));
  shadow.append(style, bar);
  const relabel = () => {
    const lang = document2.documentElement.lang || navigator.language;
    const locale2 = desktopLocale(lang) ?? "en";
    bar.setAttribute("aria-label", updateText(locale2, "applicationMenu"));
    const [application, edit] = buttons;
    if (application) application.textContent = updateText(locale2, "application");
    if (edit) edit.textContent = updateText(locale2, "edit");
  };
  relabel();
  const languageObserver = new MutationObserver(relabel);
  languageObserver.observe(document2.documentElement, { attributes: true, attributeFilter: ["lang"] });
  const standalone = document2.location.protocol === "file:";
  if (standalone) host2.dataset.standalone = "";
  const mount2 = () => {
    if (!document2.body) return;
    if (!standalone && document2.querySelector("[data-shell-overlay]") === null) return;
    document2.body.append(host2);
    mountObserver.disconnect();
  };
  const mountObserver = new MutationObserver(mount2);
  mountObserver.observe(document2.documentElement, { childList: true, subtree: true });
  mount2();
  return {
    dispose: () => {
      mountObserver.disconnect();
      languageObserver.disconnect();
      document2.removeEventListener("focusout", rememberEditor, true);
      host2.remove();
    }
  };
}
const LAYOUT_STYLE_ID = "dsh-desktop-windows-titlebar-layout-style";
const DRAG_REGION_ID = "dsh-desktop-windows-drag-region";
const MODAL_OPEN_ATTRIBUTE = "data-dsh-modal-open";
const CAPTION_CONTROL_SELECTOR = 'button, a, input, select, textarea, [role="button"], [role="tab"], [role="menuitem"], [role="switch"]';
const WINDOWS_CAPTION_NO_DRAG_SELECTOR = [
  `body.dsh-desktop-windows-titlebar-layout :is([data-window-drag], [data-window-drag-controls]) :is(${CAPTION_CONTROL_SELECTOR})`,
  "body.dsh-desktop-windows-titlebar-layout [data-dsh-no-drag]"
].join(", ");
function markWindowsTitlebar(document2) {
  const apply = (root2) => {
    root2.dataset.windowsTitlebar = "";
    root2.style.setProperty("--dsh-windows-titlebar-height", `${WINDOWS_TITLEBAR_HEIGHT}px`);
  };
  const root = document2.documentElement;
  if (root) {
    apply(root);
    return;
  }
  const observer = new MutationObserver(() => {
    const created = document2.documentElement;
    if (!created) return;
    observer.disconnect();
    apply(created);
  });
  observer.observe(document2, { childList: true });
}
function mountWindowsTitlebarLayout(options) {
  const { document: document2, ipcRenderer } = options;
  markWindowsTitlebar(document2);
  if (!document2.body) return;
  const standalone = document2.location.protocol === "file:";
  document2.body.toggleAttribute("data-dsh-standalone-titlebar", standalone);
  installLayout(document2);
  if (document2.location.protocol === "file:") installDragRegion(document2);
  trackModals(document2);
  mountWindowsMenuBar({ document: document2, ipcRenderer });
  syncTheme(document2, ipcRenderer);
  const themeObserver2 = new MutationObserver(() => syncTheme(document2, ipcRenderer));
  themeObserver2.observe(document2.body, {
    attributes: true,
    attributeFilter: ["data-ds-dark-theme", "class", "style"]
  });
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    syncTheme(document2, ipcRenderer);
  });
}
function installLayout(document2) {
  document2.body.classList.add("dsh-desktop-windows-titlebar-layout");
  if (document2.getElementById(LAYOUT_STYLE_ID)) return;
  const style = document2.createElement("style");
  style.id = LAYOUT_STYLE_ID;
  style.textContent = `
    html, body { height: 100% !important; }
    body.dsh-desktop-windows-titlebar-layout {
      box-sizing: border-box !important;
      height: 100% !important;
      padding-top: 0 !important;
    }
    /* Local recovery pages do not have Harness AppFrame to reserve a caption
       row. Keep their logo/actions below both the menu and native controls. */
    body.dsh-desktop-windows-titlebar-layout[data-dsh-standalone-titlebar] {
      padding-top: ${WINDOWS_TITLEBAR_HEIGHT}px !important;
    }
    body.dsh-desktop-windows-titlebar-layout[data-dsh-standalone-titlebar] > .shell {
      height: 100% !important;
      min-height: 0 !important;
    }
    body.dsh-desktop-windows-titlebar-layout > #root {
      height: 100% !important;
      min-height: 0 !important;
    }
    /* A drag region wins over a dialog's buttons in the caption row, so both
       Harness's caption strip and Desktop's own give way while one is open. */
    html[${MODAL_OPEN_ATTRIBUTE}] :has(> [data-shell-overlay])::before {
      -webkit-app-region: no-drag !important;
    }
    html[${MODAL_OPEN_ATTRIBUTE}] #${DRAG_REGION_ID} { display: none !important; }
    ${WINDOWS_CAPTION_NO_DRAG_SELECTOR} {
      -webkit-app-region: no-drag !important;
    }
    #${DRAG_REGION_ID} {
      position: fixed;
      z-index: 10;
      top: 0;
      left: 0;
      right: calc(100vw - env(titlebar-area-x, 0px) - env(titlebar-area-width, calc(100vw - 140px)));
      height: ${WINDOWS_TITLEBAR_HEIGHT}px;
      background: transparent;
      pointer-events: none;
      user-select: none;
      -webkit-app-region: drag;
    }
  `;
  document2.head.appendChild(style);
}
function installDragRegion(document2) {
  if (document2.getElementById(DRAG_REGION_ID)) return;
  const dragRegion = document2.createElement("div");
  dragRegion.id = DRAG_REGION_ID;
  dragRegion.setAttribute("aria-hidden", "true");
  document2.body.appendChild(dragRegion);
}
function trackModals(document2) {
  const modalSelector = 'dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]';
  const update = () => {
    const hasModal = Array.from(document2.querySelectorAll(modalSelector)).some((el) => {
      if (el.offsetWidth === 0 || el.offsetHeight === 0) return false;
      const style = window.getComputedStyle(el);
      return style.visibility !== "hidden" && style.opacity !== "0";
    });
    document2.documentElement.toggleAttribute(MODAL_OPEN_ATTRIBUTE, hasModal);
  };
  let scheduled = false;
  const scheduleUpdate = () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      update();
    });
  };
  const observer = new MutationObserver(scheduleUpdate);
  observer.observe(document2.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["open", "style", "class", "hidden", "aria-hidden", "aria-modal", "role"]
  });
  update();
}
function syncTheme(document2, ipcRenderer) {
  const isDark = documentIsDark(document2);
  void ipcRenderer.invoke("desktop-titlebar:set-theme", isDark).catch((error) => {
    console.warn("[desktop-titlebar] unable to synchronize native theme", error);
  });
}
function documentIsDark(document2) {
  if (document2.body.hasAttribute("data-ds-dark-theme")) return true;
  const color = document2.defaultView?.getComputedStyle(document2.body).backgroundColor ?? "";
  const channels = color.match(/[\d.]+/g)?.slice(0, 3).map(Number);
  if (!channels || channels.length < 3 || channels.some(Number.isNaN)) {
    return document2.defaultView?.matchMedia("(prefers-color-scheme: dark)").matches ?? false;
  }
  const [red = 255, green = 255, blue = 255] = channels;
  return red * 0.2126 + green * 0.7152 + blue * 0.0722 < 128;
}
const FRAME_ID = "dsh-desktop-safe-mode-frame";
const FRAME_ORIGIN = "dsh-desktop://desktop";
function mountSafeModeFrame() {
  let pageUrl;
  let host2;
  let frameLoaded = false;
  const sync = () => {
    const root = document.documentElement;
    if (root === null) return;
    if (pageUrl === void 0) {
      host2?.remove();
      host2 = void 0;
      frameLoaded = false;
      return;
    }
    if (host2 === void 0 || !host2.isConnected) {
      host2 = document.createElement("div");
      host2.id = FRAME_ID;
      host2.style.cssText = "position:fixed;top:0;right:0;bottom:0;left:0;z-index:500;";
      const frame2 = document.createElement("iframe");
      frame2.title = "Safe Mode";
      frame2.style.cssText = "display:block;width:100%;height:100%;border:0;background:#fff;";
      frame2.addEventListener("load", () => {
        frameLoaded = true;
      });
      host2.appendChild(frame2);
      root.appendChild(host2);
    }
    const frame = host2.firstElementChild;
    if (frame instanceof HTMLIFrameElement && frame.src !== pageUrl) {
      frameLoaded = false;
      frame.src = pageUrl;
    }
  };
  electron.ipcRenderer.on(DESKTOP_IPC.safeModeFrame, (_event, value) => {
    pageUrl = safeModePageUrl(value);
    sync();
  });
  window.addEventListener("message", (event) => {
    const frame = host2?.isConnected ? host2.firstElementChild : null;
    if (!(frame instanceof HTMLIFrameElement) || !frameLoaded) return;
    const target = frame.contentWindow;
    if (target === null || event.source !== target || event.origin !== FRAME_ORIGIN) return;
    const data = event.data;
    if (typeof data !== "object" || data === null) return;
    if (!("type" in data) || data.type !== "dsh-safe-mode:action") return;
    if (!("id" in data) || typeof data.id !== "number") return;
    const id = data.id;
    const action = "action" in data ? data.action : void 0;
    const selection = "selection" in data ? data.selection : void 0;
    void electron.ipcRenderer.invoke(DESKTOP_IPC.safeModeAction, action, selection).then((result) => result, () => ({ ok: false })).then((result) => {
      target.postMessage({ type: "dsh-safe-mode:result", id, result }, FRAME_ORIGIN);
    });
  });
}
function safeModePageUrl(value) {
  if (typeof value !== "string") return void 0;
  let url;
  try {
    url = new URL(value);
  } catch {
    return void 0;
  }
  if (url.protocol !== "dsh-desktop:" || url.hostname !== "desktop" || url.pathname !== "/safe-mode.html") return void 0;
  return url.href;
}
const SAFE_MODE_RENDERER_FLAG = "--dsh-desktop-safe-mode";
function isSafeModeRenderer(argv) {
  return argv.includes(SAFE_MODE_RENDERER_FLAG);
}
const RECALL_ATTRIBUTE = "data-window-drag-recall";
function installScrollDragRegionRefresh(document2, scheduleFrame = requestAnimationFrame, cancelFrame = cancelAnimationFrame) {
  let outerFrame;
  let innerFrame;
  const pending = /* @__PURE__ */ new Set();
  const recall = () => {
    innerFrame = void 0;
    const batch = [...pending].filter((element2) => element2.isConnected !== false);
    pending.clear();
    for (const element2 of batch) element2.setAttribute(RECALL_ATTRIBUTE, "");
    scheduleFrame(() => {
      for (const element2 of batch) element2.removeAttribute(RECALL_ATTRIBUTE);
    });
  };
  const onScroll = (event) => {
    const scroller = asFrameTarget(event.target);
    if (scroller === void 0) return;
    const hosts = dragHosts(scroller);
    if (hosts.length === 0) return;
    for (const host2 of hosts) pending.add(host2);
    if (outerFrame !== void 0) cancelFrame(outerFrame);
    if (innerFrame !== void 0) cancelFrame(innerFrame);
    innerFrame = void 0;
    outerFrame = scheduleFrame(() => {
      outerFrame = void 0;
      innerFrame = scheduleFrame(recall);
    });
  };
  document2.addEventListener("scroll", onScroll, true);
  return () => {
    document2.removeEventListener("scroll", onScroll, true);
    if (outerFrame !== void 0) cancelFrame(outerFrame);
    if (innerFrame !== void 0) cancelFrame(innerFrame);
    for (const element2 of pending) element2.removeAttribute(RECALL_ATTRIBUTE);
    pending.clear();
  };
}
function dragHosts(scroller) {
  const hosts = [];
  if (scroller.hasAttribute("data-window-drag")) hosts.push(scroller);
  for (const node of scroller.querySelectorAll("[data-window-drag]")) hosts.push(node);
  return hosts;
}
function asFrameTarget(value) {
  if (value === null || typeof value !== "object") return void 0;
  const target = value;
  if (typeof target.hasAttribute !== "function" || typeof target.querySelectorAll !== "function") return void 0;
  return target;
}
function acceptsGuestKeyboardInput(document2, input) {
  if (input.kind !== "iframe" && input.kind !== "webview") return true;
  const element2 = document2.activeElement;
  if (element2 === null || !element2.isConnected || input.frameName === "") return false;
  if (input.kind === "iframe") {
    return element2 instanceof HTMLIFrameElement && element2.matches("iframe[data-sidebar-browser-frame], iframe[data-html-preview]") && element2.name === input.frameName;
  }
  return element2.matches("webview[data-sidebar-browser-frame]") && element2.getAttribute("name") === input.frameName;
}
const installations = /* @__PURE__ */ new WeakMap();
function installAppNavigationGuard(window2) {
  installations.get(window2)?.();
  if (window2.top !== window2 || window2.location.protocol !== "dsh-app:" || window2.location.host !== "app") {
    return () => void 0;
  }
  if (!("navigation" in window2) || !(window2.navigation instanceof EventTarget)) return () => void 0;
  const navigation = window2.navigation;
  const onNavigate = (event) => {
    if (!("destination" in event) || typeof event.destination !== "object" || event.destination === null || !("url" in event.destination) || typeof event.destination.url !== "string") return;
    if (new URL(event.destination.url).protocol === "about:") event.preventDefault();
  };
  const dispose = () => {
    navigation.removeEventListener("navigate", onNavigate);
    window2.removeEventListener("unload", dispose);
    if (installations.get(window2) === dispose) installations.delete(window2);
  };
  navigation.addEventListener("navigate", onNavigate);
  window2.addEventListener("unload", dispose, { once: true });
  installations.set(window2, dispose);
  return dispose;
}
const appDocument = location.protocol === `${SCHEME}:` && location.hostname === "app";
const webImportDocument = location.protocol === "file:" && location.pathname.endsWith("/web-import.html");
if (usesDesktopCaption(process.platform)) {
  markWindowsTitlebar(document);
  const mountCaption = () => {
    mountWindowsTitlebarLayout({ document, ipcRenderer: electron.ipcRenderer });
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mountCaption, { once: true });
  else mountCaption();
}
if (webImportDocument) {
  electron.contextBridge.exposeInMainWorld("dshWebImport", {
    action: (action) => electron.ipcRenderer.invoke(DESKTOP_IPC.webImportAction, action)
  });
}
if (appDocument) {
  if (process.isMainFrame) electron.contextBridge.exposeInMainWorld("previewUpdates", {
    request: (action) => electron.ipcRenderer.invoke("dsh-preview:updates", action),
    subscribe: (fn) => {
      const receive = (_event, state) => fn(state);
      electron.ipcRenderer.on("dsh-preview:updates", receive);
      return () => electron.ipcRenderer.removeListener("dsh-preview:updates", receive);
    }
  });
  electron.contextBridge.exposeInMainWorld("__DSH_PRODUCT_NAME__", preloadProductName(process.argv));
  installAppNavigationGuard(window);
  markDesktopPlatform(document, process.platform);
  if (process.platform === "darwin") {
    mountMacosPreviewChrome(document, () => electron.webFrame.getZoomFactor(), (listener) => {
      const receive = (_event, value) => {
        if (typeof value === "boolean") listener(value);
      };
      electron.ipcRenderer.on(DESKTOP_IPC.windowFullscreen, receive);
      return () => electron.ipcRenderer.off(DESKTOP_IPC.windowFullscreen, receive);
    });
    const mountTheme = () => {
      if (document.body === null) return;
      const dispose = mountMacosWindowTheme(document, electron.ipcRenderer);
      window.addEventListener("unload", dispose, { once: true });
    };
    if (document.body !== null) mountTheme();
    else document.addEventListener("DOMContentLoaded", mountTheme, { once: true });
  }
  setupDesktopStoragePersistence();
  const mountUpdateUi = () => {
    mountDesktopUpdateUi();
  };
  if (document.documentElement) mountUpdateUi();
  else document.addEventListener("DOMContentLoaded", mountUpdateUi, { once: true });
  mountSafeModeFrame();
  electron.contextBridge.exposeInMainWorld("dshDesktopBoot", {
    ready: () => electron.ipcRenderer.invoke(DESKTOP_IPC.boot),
    failed: (message) => electron.ipcRenderer.invoke(DESKTOP_IPC.bootFailed, message)
  });
  electron.contextBridge.exposeInMainWorld("__DSH_HOST_PATHS__", {
    pathFor: (file) => electron.webUtils.getPathForFile(file)
  });
  electron.contextBridge.exposeInMainWorld("dshPlatform", {
    open: (page, bounds) => electron.ipcRenderer.invoke(PLATFORM_IPC.open, page, bounds),
    setBounds: (bounds) => electron.ipcRenderer.invoke(PLATFORM_IPC.bounds, bounds),
    close: () => electron.ipcRenderer.invoke(PLATFORM_IPC.close)
  });
}
const desktopBridge = { protocolVersion: 1 };
if (appDocument) {
  desktopBridge.keyboard = {
    closeWindow: (revision) => electron.ipcRenderer.invoke(DESKTOP_IPC.shortcutsCloseWindow, revision),
    subscribe: (listener) => {
      const handle = (_event, input) => {
        if (!acceptsGuestKeyboardInput(document, input)) return;
        listener(input);
      };
      electron.ipcRenderer.on(DESKTOP_IPC.shortcutsInput, handle);
      return () => {
        electron.ipcRenderer.off(DESKTOP_IPC.shortcutsInput, handle);
      };
    }
  };
  desktopBridge.shortcuts = {
    get: (definitions) => electron.ipcRenderer.invoke(DESKTOP_IPC.shortcutsGet, definitions),
    edit: (edit, revision) => electron.ipcRenderer.invoke(DESKTOP_IPC.shortcutsEdit, edit, revision),
    recording: (active) => electron.ipcRenderer.invoke(DESKTOP_IPC.shortcutsRecording, active),
    subscribe: (listener) => {
      const handle = (_event, snapshot) => {
        listener(snapshot);
      };
      electron.ipcRenderer.on(DESKTOP_IPC.shortcutsChanged, handle);
      return () => {
        electron.ipcRenderer.off(DESKTOP_IPC.shortcutsChanged, handle);
      };
    }
  };
  desktopBridge.browser = createSidebarBrowserBridge();
  desktopBridge.fileDrag = {
    prepare: (source, requestId) => electron.ipcRenderer.invoke(DESKTOP_IPC.fileDragPrepare, source, requestId),
    cancel: (requestId) => {
      void electron.ipcRenderer.invoke(DESKTOP_IPC.fileDragCancel, requestId).catch(() => void 0);
    },
    start: (handle) => electron.ipcRenderer.invoke(DESKTOP_IPC.fileDragStart, handle),
    release: (handle) => {
      void electron.ipcRenderer.invoke(DESKTOP_IPC.fileDragRelease, handle).catch(() => void 0);
    }
  };
  desktopBridge.openRepairAgent = () => electron.ipcRenderer.invoke(DESKTOP_IPC.repairOpen);
  desktopBridge.restartHarness = () => electron.ipcRenderer.invoke(DESKTOP_IPC.restartHarness);
  desktopBridge.getRepairDraft = (sessionId) => electron.ipcRenderer.invoke(DESKTOP_IPC.repairDraftGet, sessionId);
  desktopBridge.acknowledgeRepairDraft = (sessionId, token) => electron.ipcRenderer.invoke(DESKTOP_IPC.repairDraftAck, sessionId, token);
}
if (appDocument && !isSafeModeRenderer(process.argv)) {
  electron.contextBridge.exposeInMainWorld("reviewCapture", {
    select: (box) => navigator.userActivation.isActive ? electron.ipcRenderer.invoke("review:capture", box) : Promise.reject(new Error("User action required")),
    save: (png) => navigator.userActivation.isActive ? electron.ipcRenderer.invoke("review:export", png) : Promise.reject(new Error("User action required"))
  });
  desktopBridge.openMobilePairing = () => electron.ipcRenderer.invoke(DESKTOP_IPC.mobileOpen);
  desktopBridge.getMobileStatus = () => electron.ipcRenderer.invoke(DESKTOP_IPC.mobileStatus);
  desktopBridge.onMobileStatus = (listener) => {
    const receive = (_event, status) => {
      if (typeof status !== "object" || status === null || !("connected" in status)) return;
      listener({ connected: status.connected === true });
    };
    electron.ipcRenderer.on(DESKTOP_IPC.mobileStatusChanged, receive);
    return () => {
      electron.ipcRenderer.removeListener(DESKTOP_IPC.mobileStatusChanged, receive);
    };
  };
}
if (appDocument) {
  electron.contextBridge.exposeInMainWorld("__DSH_DIRECTORY_PICKER__", {
    pick: () => electron.ipcRenderer.invoke(DESKTOP_IPC.directoryPick)
  });
  electron.contextBridge.exposeInMainWorld("__DSH_LOCALE__", {
    read: () => electron.ipcRenderer.invoke(DESKTOP_IPC.localeBootstrap),
    onChange: (locale2) => {
      if (typeof locale2 === "string") electron.ipcRenderer.send(DESKTOP_IPC.localeChanged, locale2);
    }
  });
}
electron.contextBridge.exposeInMainWorld("dshDesktop", desktopBridge);
if (appDocument && process.platform === "darwin") installScrollDragRegionRefresh(document);
