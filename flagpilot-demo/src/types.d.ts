declare module 'flagsmith' {
  const flagsmith: {
    hasFeature(name: string): boolean;
    getValue(name: string): string;
    isFeatureEnabled(name: string): boolean;
    getFeatureValue(name: string): string;
  };
  export default flagsmith;
}
