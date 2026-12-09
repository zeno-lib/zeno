"use client"

import { useSearchParams } from "next/navigation"
import type { ParserMap, SetValues } from "nuqs"
import { useQueryStates } from "nuqs"
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react"
import type { QueryStates } from "./parsers"
import { createQueryStatesStorage } from "./parsers"

const readStorage = (key: string) => {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

const writeStorage = (key: string, search: string) => {
  try {
    if (search === "") {
      window.localStorage.removeItem(key)
    } else {
      window.localStorage.setItem(key, search)
    }
  } catch {
    // Blocked or full storage: the URL still holds the choice.
  }
}

/* Storage is read on each render; the setter's URL change is what re-renders. */
const subscribeToNothing = () => () => undefined

/**
 * nuqs' `useQueryStates`, whose last choice local storage keeps under
 * `storageKey`. The URL wins, so a link or the back button shows what it
 * holds, even a default it spells out (`?test=false`). A URL with none of
 * these states, such as a page reached from the sidebar, gets the stored ones
 * back: on its first render after client navigation, and right after
 * hydration on a full load. Every change made through the setter is kept. Pass
 * a key per signed-in user, so a choice never follows the browser to the next
 * account, and `undefined` while no one is signed in, which keeps nothing.
 *
 * `queryStates` comes from `defineQueryStates`, at module scope: it is read on
 * the first render only.
 */
export const useStoredQueryStates = <KeyMap extends ParserMap>(
  storageKey: string | undefined,
  { parsers, urlKeys }: Omit<QueryStates<KeyMap>, "key">
) => {
  const [storage] = useState(() => createQueryStatesStorage(parsers, urlKeys))
  const [values, setQueryStates] = useQueryStates(parsers, { urlKeys })
  const searchParams = useSearchParams()
  const isInUrl = Object.keys(parsers).some((key) =>
    searchParams.has(urlKeys[key] ?? key)
  )
  // `null` on the server and while hydrating, so both render the URL's states.
  const stored = useSyncExternalStore(
    subscribeToNothing,
    () => (storageKey === undefined ? null : readStorage(storageKey)),
    () => null
  )
  const restored = useMemo(
    () => (isInUrl ? null : storage.fromStored(stored)),
    [isInUrl, storage, stored]
  )

  useEffect(() => {
    if (!restored) {
      return
    }
    // In a task of its own: nuqs drops the URL updates queued before the
    // navigation that mounted the page writes its own history entry.
    const timeout = setTimeout(() => setQueryStates(restored))
    return () => clearTimeout(timeout)
  }, [restored, setQueryStates])

  const setValues = useCallback<SetValues<KeyMap>>(
    (update, options) =>
      setQueryStates((previous) => {
        const patch = typeof update === "function" ? update(previous) : update
        if (storageKey !== undefined) {
          // `undefined` keeps a state as it is, and `null` resets them all.
          const changed = Object.fromEntries(
            Object.entries(patch ?? {}).filter(
              ([, value]) => value !== undefined
            )
          )
          const next = patch === null ? {} : { ...previous, ...changed }
          writeStorage(storageKey, storage.toStored(next))
        }
        return patch
      }, options),
    [setQueryStates, storage, storageKey]
  )

  return [restored ?? values, setValues] as const
}
