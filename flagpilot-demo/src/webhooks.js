import flagsmith from 'flagsmith';

// Reads client-readable webhook config (contains FAKE tokens in Development)
export function getWebhookConfig() {
  const cfg = JSON.parse(flagsmith.getValue('webhook_integration_cfg'));
  return {
    webhookUrl: cfg.webhookUrl,
  };
}
