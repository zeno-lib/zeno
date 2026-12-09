import { parseAsBoolean } from "nuqs"
import { describe, expect, test } from "vitest"
import {
  createQueryStatesStorage,
  defineQueryStates,
  parseAsLiteralList,
} from "./stored-query-states"

const { parsers, urlKeys } = defineQueryStates("filters", {
  archived: parseAsBoolean.withDefault(false),
  statuses: ["status", parseAsLiteralList(["OPEN", "CLOSED"], ["OPEN"])],
})

const storage = createQueryStatesStorage(parsers, urlKeys)

describe("stored query states", () => {
  test("keeps nothing for the defaults, so they never come back over a choice", () => {
    expect(storage.toStored({ archived: false, statuses: ["OPEN"] })).toBe("")
  })

  test("gives back what it kept", () => {
    const stored = storage.toStored({ archived: true, statuses: [] })
    expect(storage.fromStored(stored)).toEqual({ archived: true, statuses: [] })
  })

  test("drops a stored value that no longer parses", () => {
    expect(storage.fromStored("?status=OPEN,ARCHIVED&archived=true")).toEqual({
      archived: true,
      statuses: ["OPEN"],
    })
  })

  test("puts back the default of a list none of whose values parses", () => {
    expect(storage.fromStored("?status=ARCHIVED&archived=true")).toEqual({
      archived: true,
      statuses: ["OPEN"],
    })
  })

  test("reads an explicitly empty list as empty", () => {
    expect(storage.fromStored("?status=")).toEqual({
      archived: false,
      statuses: [],
    })
  })

  test.each([
    ["nothing kept", null],
    ["only values that no longer parse", "?status=ARCHIVED"],
    ["only defaults", "?status=OPEN"],
    ["a value in another format", '{"statuses":["CLOSED"]}'],
  ])("restores nothing from %s", (_, stored) => {
    expect(storage.fromStored(stored)).toBeNull()
  })
})
