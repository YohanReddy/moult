"use client";

import { createContext, useContext, useEffect } from "react";

export type PageCommands = { heading: string; commands: { label: string; run: () => void }[] };

export const CommandRegistry = createContext<(commands: PageCommands | null) => void>(() => {});

/** Adds the current page's own commands to the command menu while it is open. Memoize `commands`. */
export function usePageCommands(commands: PageCommands | null) {
  const register = useContext(CommandRegistry);
  useEffect(() => {
    register(commands);
    return () => register(null);
  }, [register, commands]);
}
