declare module 'stylis' {
  export function prefixer(
    element: { type: string; props?: string[] | string; value?: string },
    index: number,
    children: unknown[],
    callback: unknown,
  ): string | void;
}
