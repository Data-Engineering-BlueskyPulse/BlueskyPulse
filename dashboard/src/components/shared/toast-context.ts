import { createContext, useContext } from 'react';

export type ToastApi = {
  success: (message: string) => void;
  error: (message: string) => void;
};

// Without a provider a toast is a no-op, so components stay renderable alone.
const silent: ToastApi = { success: () => {}, error: () => {} };

export const ToastContext = createContext<ToastApi>(silent);
export const useToast = () => useContext(ToastContext);
