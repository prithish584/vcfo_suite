# Fonts

`Roboto-Regular.ttf`, `Roboto-Medium.ttf` and `Roboto-Bold.ttf` are Latin subsets of Roboto (Google,
Apache License 2.0), cut from `@fontsource/roboto` 4.5.8 to the characters the MIS PDF prints, with
the rupee sign (U+20B9) and the minus sign (U+2212). The MIS PDF (`src/lib/mis/report/pdf.tsx`)
registers them so ₹ prints; the built-in Helvetica has no rupee sign.
