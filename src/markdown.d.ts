/** A markdown file imported as its text: Vite reads `?raw`, tsdown inlines `.md`. */
declare module '*.md?raw' {
  const text: string;
  export default text;
}
