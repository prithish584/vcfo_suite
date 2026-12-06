# Output templates (chat, visual, simple English)

## Prior work
```
CODE PRIOR WORK — "<thing>"
┌────────────────────────┬──────┬────────────┬──────────────┬─────────┬────────────────────┐
│ candidate (link)       │ ★    │ last push  │ cost         │ verdict │ why                │
├────────────────────────┼──────┼────────────┼──────────────┼─────────┼────────────────────┤
│ vendor official MCP    │  —   │ active     │ free, 1k/day │ adopt   │ official, maintained│
│ org/repo               │ 340  │ 2026-10    │ free (MIT)   │ extend  │ good auth, no tests│
│ org/old-repo           │ 1.2k │ 2023-02    │ free         │ skip    │ dead               │
└────────────────────────┴──────┴────────────┴──────────────┴─────────┴────────────────────┘
Recommendation: <one line>
```

## UI references
```
UI REFERENCES — "<pattern>"
┌──────────┬───────────────────┬────────────────────────────┐
│ app      │ pattern           │ steal this                 │
├──────────┼───────────────────┼────────────────────────────┤
│ Linear   │ cmd-K menu        │ every action from keyboard │
│ Stripe   │ side drawer edit  │ edit without leaving list  │
│ Notion   │ inline + slash    │ no separate form page      │
└──────────┴───────────────────┴────────────────────────────┘
```

## Options
```
A  drawer (from Stripe)        B  inline edit (from Notion)    C  full page (bold)
┌────────────┬──────┐          ┌───────────────────┐          ┌───────────────────┐
│ list       │ edit │          │ row ▸ click edits │          │ big focused form  │
│ list       │ form │          │ row               │          │ one step at a time│
└────────────┴──────┘          └───────────────────┘          └───────────────────┘
+ keeps context                + fastest                      + calm, no clutter
- narrow on phone              - hard for long forms          - leaves the list
                    ★ recommend A: matches TASTE.md "edit without losing place"
```

## Taste mirror
```
You want: <feeling>.  Because: <their reason>.  So I will: <concrete choice>.   OK?
```
