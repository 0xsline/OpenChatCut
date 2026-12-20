# 99 style guides

Each directory contains a `STYLE.md` for one catalog style. The catalog and runtime directives remain the executable source of truth; regenerate the documents after changing them with:

```sh
npm run generate:style-guides
```

The guide verification checks all 99 files against the current style catalog and runtime guidance.
