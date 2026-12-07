export async function cookies() {
  return {
    getAll() {
      return [];
    },
    get() {
      return undefined;
    },
    set() {},
  };
}

export async function headers() {
  return new Headers();
}
