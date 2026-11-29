declare module 'flagsmith' {
  const flagsmith: {
    hasFeature(name: string): boolean;
    getValue(name: string): string | number | boolean | null;
    isFeatureEnabled(name: string): boolean;
    getFeatureValue(name: string): string | number | boolean | null;
  };
  export default flagsmith;
}

declare module 'react' {
  const React: unknown;
  export default React;
}
