"use client"

import type { ParserMap, SetValues, UrlKeys } from "nuqs"
import { parseAsString, useQueryStates } from "nuqs"
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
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
  // Each state's raw query, `null` when the URL lacks it.
  const [presenceParsers] = useState(() =>
    Object.fromEntries(Object.keys(parsers).map((key) => [key, parseAsString]))
  )
  const [values, setQueryStates] = useQueryStates(parsers, { urlKeys })
  // Read through nuqs, which has the setter's change before the URL does.
  const [queries] = useQueryStates(presenceParsers, {
    // The same keys as `parsers`, so the same URL keys.
    urlKeys: urlKeys as UrlKeys<typeof presenceParsers>,
  })
  const isInUrl = Object.values(queries).some((query) => query !== null)
  // While a setter's update is on its way to the URL, what is stored is that
  // update, not a choice to restore: restoring it would flush the URL update a
  // call site debounces, and nuqs shows the URL's states again as it flushes.
  const [pendingUpdates, setPendingUpdates] = useState(0)
  // `null` on the server and while hydrating, so both render the URL's states.
  const stored = useSyncExternalStore(
    subscribeToNothing,
    () => (storageKey === undefined ? null : readStorage(storageKey)),
    () => null
  )
  const restored = useMemo(
    () => (isInUrl || pendingUpdates > 0 ? null : storage.fromStored(stored)),
    [isInUrl, pendingUpdates, storage, stored]
  )

  // Read by the setter, so it stays stable.
  const isInUrlRef = useRef(isInUrl)
  useLayoutEffect(() => {
    isInUrlRef.current = isInUrl
  }, [isInUrl])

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
    (update, options) => {
      const settled = setQueryStates((previous) => {
        // On a URL with none of the states, build on the kept choice, read
        // from storage itself: the restore may not have landed, or even been
        // read on a full load. It goes to the URL along with the change.
        const restoring =
          isInUrlRef.current || storageKey === undefined
            ? null
            : storage.fromStored(readStorage(storageKey))
        const current = restoring ?? previous
        const patch = typeof update === "function" ? update(current) : update
        // `undefined` keeps a state as it is, and `null` resets them all.
        const changed = Object.fromEntries(
          Object.entries(patch ?? {}).filter(([, value]) => value !== undefined)
        )
        const next = patch === null ? null : { ...current, ...changed }
        if (storageKey !== undefined) {
          writeStorage(storageKey, storage.toStored(next ?? {}))
        }
        return restoring ? next : patch
      }, options)
      // Counted once the call returns, so a throwing update blocks no restore.
      setPendingUpdates((count) => count + 1)
      const done = () => setPendingUpdates((count) => count - 1)
      settled.then(done, done)
      return settled
    },
    [setQueryStates, storage, storageKey]
  )

  return [restored ?? values, setValues] as const
}
