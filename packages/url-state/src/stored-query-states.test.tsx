import { act, cleanup, renderHook } from "@zeno-lib/test/testing-library"
import { debounce, parseAsBoolean, parseAsString } from "nuqs"
import {
  NuqsTestingAdapter,
  withNuqsTestingAdapter,
} from "nuqs/adapters/testing"
import type { ReactNode } from "react"
import { useEffect } from "react"
import { afterEach, expect, test, vi } from "vitest"
import { defineQueryStates } from "./parsers"
import { useStoredQueryStates } from "./stored-query-states"

const filters = defineQueryStates("filters", {
  mine: parseAsBoolean.withDefault(false),
})

const wait = (ms: number) =>
  act(() => new Promise((resolve) => setTimeout(resolve, ms)))

afterEach(() => {
  cleanup()
  window.localStorage.clear()
})

test("restores the kept choice on a URL that names none of the states", async () => {
  window.localStorage.setItem("filters", "?mine=true")
  const onUrlUpdate = vi.fn()

  const { result } = renderHook(
    () => useStoredQueryStates("filters", filters),
    { wrapper: withNuqsTestingAdapter({ onUrlUpdate, searchParams: "" }) }
  )
  await wait(100)

  expect(result.current[0]).toEqual({ mine: true })
  expect(onUrlUpdate.mock.calls.at(-1)?.[0].queryString).toBe("?mine=true")
})

// The setter's own change, on its way to the URL, is no kept choice to put
// back: restoring it would flush the URL update the call site debounces.
test("keeps the call site's debounce on a change from a bare URL", async () => {
  const onUrlUpdate = vi.fn()
  const { result } = renderHook(
    () => useStoredQueryStates("filters", filters),
    { wrapper: withNuqsTestingAdapter({ onUrlUpdate, searchParams: "" }) }
  )

  await act(() => {
    result.current[1]({ mine: true }, { limitUrlUpdates: debounce(1000) })
  })
  await wait(200)
  expect(onUrlUpdate).not.toHaveBeenCalled()

  await wait(1000)
  expect(onUrlUpdate).toHaveBeenCalledOnce()
  expect(window.localStorage.getItem("filters")).toBe("?mine=true")
})

// The same page, still mounted, reached again through a link that names none
// of its states (a sidebar link to the route it is on).
test("restores again on a bare URL after a change, in the same mount", async () => {
  let url = ""
  const { rerender, result } = renderHook(
    () => useStoredQueryStates("filters", filters),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <NuqsTestingAdapter hasMemory searchParams={url}>
          {children}
        </NuqsTestingAdapter>
      ),
    }
  )
  await act(() => result.current[1]({ mine: true }))
  await wait(100)

  url = "?page=2"
  rerender()
  await wait(100)

  expect(result.current[0]).toEqual({ mine: true })
})

// A change made before the restore lands builds on what the page shows.
test("keeps the restored choice through a change made before it lands", async () => {
  const search = defineQueryStates("search", {
    mine: parseAsBoolean.withDefault(false),
    q: parseAsString,
  })
  window.localStorage.setItem("search", "?mine=true")
  const onUrlUpdate = vi.fn()
  const { result } = renderHook(() => useStoredQueryStates("search", search), {
    wrapper: withNuqsTestingAdapter({ onUrlUpdate, searchParams: "" }),
  })

  await act(() => {
    result.current[1]({ q: "a" })
  })
  await wait(100)

  expect(onUrlUpdate.mock.calls.at(-1)?.[0].queryString).toBe("?mine=true&q=a")
  expect(window.localStorage.getItem("search")).toBe("?mine=true&q=a")
})

// On a full load, a mount effect can call the setter before the render that
// reads storage: it still builds on the kept choice, not the defaults.
test("keeps the stored choice through a change made in a mount effect", async () => {
  const search = defineQueryStates("search", {
    mine: parseAsBoolean.withDefault(false),
    q: parseAsString,
  })
  window.localStorage.setItem("search", "?mine=true")
  const onUrlUpdate = vi.fn()
  renderHook(
    () => {
      const [, setValues] = useStoredQueryStates("search", search)
      useEffect(() => {
        setValues({ q: "a" })
      }, [setValues])
    },
    {
      // A full load: hydration renders the server snapshot, storage unread.
      hydrate: true,
      wrapper: withNuqsTestingAdapter({ onUrlUpdate, searchParams: "" }),
    }
  )
  await wait(100)

  expect(onUrlUpdate.mock.calls.at(-1)?.[0].queryString).toBe("?mine=true&q=a")
  expect(window.localStorage.getItem("search")).toBe("?mine=true&q=a")
})
