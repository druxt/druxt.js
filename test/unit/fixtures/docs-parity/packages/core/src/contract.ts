/** Makes the factory's contract. */
export function factoryContract({ props }) {
  /** The wrapper candidates. */
  const componentOptions = () => [['Default']]

  return {
    componentOptions,
    /**
     * Reads the data.
     *
     * @param ctx - The module context.
     */
    fetchData: async (ctx) => ctx.client.get(props.path),
  }
}

/** Adds the slots to a contract. */
export const withSlots = (contract) => {
  return {
    ...contract,
    /** The wrapper's slots. */
    slots: () => ({}),
  }
}
