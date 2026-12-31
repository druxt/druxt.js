// github-slugger 1.5.0, which the docs build pins to slug as GitHub did, ships no types: what the docs test calls.
declare module 'github-slugger' {
  export default class GithubSlugger {
    slug(value: string, maintainCase?: boolean): string
    reset(): void
  }
}
