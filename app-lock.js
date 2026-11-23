/* Optional app lock: PIN (salted PBKDF2) everywhere, plus biometric on Android. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(root);
  else root.NotebookLock = factory(root);
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  const STORAGE_KEY = "homelab-notebook-lock-v1";
  const Sec = () => root.NotebookSecurity;

  function load() {
    try {
      const raw = root.localStorage && root.localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : { enabled: false, pin: null, biometric: false };
    } catch {
      return { enabled: false, pin: null, biometric: false };
    }
  }

  function save(record) {
    if (root.localStorage) root.localStorage.setItem(STORAGE_KEY, JSON.stringify(record));
  }

  function nativeApp() {
    try {
      return !!(root.Capacitor && root.Capacitor.isNativePlatform && root.Capacitor.isNativePlatform());
    } catch {
      return false;
    }
  }

  function biometricApi() {
    return root.NativeBiometric || null;
  }

  async function isBiometricAvailable() {
    const api = biometricApi();
    if (!api || !nativeApp()) return false;
    try {
      const result = await api.isAvailable();
      return !!(result && (result.isAvailable === true || result.available === true || result === true));
    } catch {
      return false;
    }
  }

  async function verifyBiometric(reason) {
    const api = biometricApi();
    if (!api) throw new Error("Biometric unlock isn’t available on this device.");
    await api.verify({
      reason: reason || "Unlock Homelab Notebook",
      title: "Unlock Homelab Notebook",
      subtitle: "Confirm it’s you",
      description: reason || "Unlock Homelab Notebook"
    });
    return true;
  }

  async function setPin(pin, biometric) {
    const rec = await Sec().makePinRecord(pin);
    const next = { enabled: true, pin: rec, biometric: !!biometric };
    save(next);
    return next;
  }

  function disable() {
    const next = { enabled: false, pin: null, biometric: false };
    save(next);
    return next;
  }

  function isEnabled() {
    const rec = load();
    return !!(rec && rec.enabled && rec.pin && rec.pin.hash);
  }

  function wantsBiometric() {
    const rec = load();
    return !!(rec && rec.enabled && rec.biometric);
  }

  async function unlockWithPin(pin) {
    const rec = load();
    if (!rec || !rec.pin) return false;
    return Sec().verifyPin(rec.pin, pin);
  }

  return {
    STORAGE_KEY,
    load,
    save,
    isEnabled,
    wantsBiometric,
    isBiometricAvailable,
    verifyBiometric,
    setPin,
    disable,
    unlockWithPin,
    nativeApp
  };
});
