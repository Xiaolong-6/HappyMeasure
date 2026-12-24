import { invoke, isTauri } from "@tauri-apps/api/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { load } from "./model";
import { nextUpdateCheck, type UpdateResult } from "./updatePolicy";

// Only called by the main window. The package probe and the browser preview
// never initiate network requests. Checking holds no measurement lock.
export function useDesktopUpdates(
  enabled: boolean,
  automatic: boolean,
  idle: boolean,
) {
  const available = enabled && isTauri();
  const [result, setResult] = useState<UpdateResult>();
  const [checking, setChecking] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [error, setError] = useState("");
  const [later, defer] = useState(false);
  const checkingRef = useRef(false);

  const check = useCallback(
    async (background = false) => {
      if (!available || checkingRef.current) return;
      const now = Date.now();
      if (background && nextUpdateCheck(load("lastUpdateCheck", null), now))
        return;
      try {
        localStorage.setItem("hm:lastUpdateCheck", String(now));
      } catch {
        // If the daily limit cannot be stored, rely on manual checks.
        if (background) return;
      }
      checkingRef.current = true;
      setChecking(true);
      setError("");
      try {
        const current = await invoke<UpdateResult>("check_update");
        setResult(current);
        defer(false);
      } catch (reason) {
        if (!background) {
          setResult(undefined);
          setError(String(reason) || "Update check failed. Try again later.");
        }
      } finally {
        checkingRef.current = false;
        setChecking(false);
      }
    },
    [available],
  );

  useEffect(() => {
    if (!available || !automatic || !idle || checking || installing) return;
    const wait = nextUpdateCheck(load("lastUpdateCheck", null), Date.now());
    const timer = window.setTimeout(
      () => void check(true),
      Math.max(1500, wait),
    );
    return () => clearTimeout(timer);
  }, [available, automatic, idle, checking, installing, check]);

  const release = result?.status === "available" ? result : undefined;
  return {
    available,
    result,
    checking,
    installing,
    setInstalling,
    error,
    release,
    notify: !!release && !later,
    defer: () => defer(true),
    check: () => check(),
  };
}
