import { useCallback, useEffect, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { useAuth } from "../auth/AuthProvider";

function readDraft<T>(key: string, fallback: T): T {
  try {
    const saved = window.sessionStorage.getItem(key);
    return saved === null ? fallback : JSON.parse(saved) as T;
  } catch (error) {
    console.error(`Could not restore form draft "${key}".`, error);
    return fallback;
  }
}

export function useSessionDraft<T>(
  name: string,
  initialValue: T,
): [T, Dispatch<SetStateAction<T>>, (nextValue?: T) => void] {
  const { session } = useAuth();
  const storageKey = `barekuma:form-draft:v1:${session?.user.id ?? "anonymous"}:${name}`;
  const initialValueRef = useRef(initialValue);
  initialValueRef.current = initialValue;
  const [value, setValue] = useState(() => readDraft(storageKey, initialValue));
  const [hydratedKey, setHydratedKey] = useState(storageKey);

  useEffect(() => {
    if (hydratedKey === storageKey) return;
    setValue(readDraft(storageKey, initialValueRef.current));
    setHydratedKey(storageKey);
  }, [hydratedKey, storageKey]);

  useEffect(() => {
    if (hydratedKey !== storageKey) return;
    try {
      window.sessionStorage.setItem(storageKey, JSON.stringify(value));
    } catch (error) {
      console.error(`Could not save form draft "${storageKey}".`, error);
    }
  }, [hydratedKey, storageKey, value]);

  const clearDraft = useCallback((nextValue: T = initialValueRef.current) => {
    try {
      window.sessionStorage.removeItem(storageKey);
    } catch (error) {
      console.error(`Could not clear form draft "${storageKey}".`, error);
    }
    setValue(nextValue);
  }, [storageKey]);

  return [value, setValue, clearDraft];
}
