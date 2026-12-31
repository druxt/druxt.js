// A class: its methods, accessors and fields.

/** The JSON:API client. */
export class DruxtClient {
  /** The base URL. */
  get baseUrl(): string {
    return '/'
  }

  /** Gets the index. */
  getIndex = (prefix?: string): string => `${prefix}/jsonapi`

  /**
   * Gets a resource.
   *
   * @param type - The resource type.
   * @param id - The resource id.
   * @param query - A query string.
   * @param prefix - A language prefix.
   */
  async getResource(type: string, id: string, query?: string, prefix?: string): Promise<string> {
    return [type, id, query, prefix].join()
  }
}
