---
"@zeno-lib/forms": patch
---

`RadioGroupField`, and so `YesNoField`, names its radio group by its label (`aria-labelledby`), so a screen reader reads the question before the options. Re-add the `create-form` item with the shadcn CLI to get it.

`dateInputControlProps` takes a date input that reports the picked day as a `Date` or a timestamp string (`toISOString()`), not epoch milliseconds: a number could be the day's local or UTC midnight, which are different days on one side of UTC. Its JSDoc now says so.
