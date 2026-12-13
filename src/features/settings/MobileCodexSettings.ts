import { Notice, Setting, type ToggleComponent } from 'obsidian';

import { ProviderRegistry } from '../../core/providers/ProviderRegistry';
import { ProviderSettingsCoordinator } from '../../core/providers/ProviderSettingsCoordinator';
import type { PocketCodexSettings } from '../../core/types';
import type { FeatureHost } from '../FeatureHost';

type MobileCodexConfig = {
  enabled?: boolean;
  safeMode?: string;
  customModels?: string;
  discoveredModels?: Array<{ model?: string; isDefault?: boolean }>;
};

function getCodexConfig(settings: PocketCodexSettings): MobileCodexConfig {
  return (settings.providerConfigs as unknown as Record<string, MobileCodexConfig>).codex ?? {};
}

function getInitialModel(settings: PocketCodexSettings): string {
  const saved = settings.savedProviderModel?.codex;
  if (saved) {
    return saved.startsWith('openai-codex/') ? saved.slice('openai-codex/'.length) : saved;
  }
  const models = getCodexConfig(settings).discoveredModels ?? [];
  return models.find(entry => entry.isDefault)?.model ?? models[0]?.model
    ?? (settings.settingsProvider === 'codex'
      ? settings.model.replace(/^openai-codex\//, '')
      : '');
}

export function configureMobileCodex(
  settings: PocketCodexSettings,
  modelId: string,
): void {
  const model = modelId.trim();
  if (!model) {
    throw new Error('Enter a Codex model ID or choose a model already discovered by Codex.');
  }

  const codex = getCodexConfig(settings);
  const customModels = (codex.customModels ?? '').split(/[\s,]+/).filter(Boolean);
  if (!codex.discoveredModels?.some(entry => entry.model === model)
    && !customModels.includes(model)) {
    customModels.push(model);
  }
  settings.providerConfigs = {
    ...settings.providerConfigs,
    codex: {
      ...codex,
      enabled: true,
      safeMode: 'workspace-write',
      customModels: customModels.join('\n'),
    },
  };

  settings.savedProviderModel = { ...settings.savedProviderModel, codex: model };
  settings.savedProviderPermissionMode = {
    ...settings.savedProviderPermissionMode,
    codex: 'normal',
  };
  settings.settingsProvider = 'codex';
  ProviderSettingsCoordinator.projectProviderState(settings, 'codex');
  settings.permissionMode = 'normal';
}

export function renderMobileCodexSettings(container: HTMLElement, plugin: FeatureHost): void {
  const settings = plugin.settings;
  const codex = getCodexConfig(settings);
  const discoveredModels = codex.discoveredModels ?? [];
  const codexEnabled = codex.enabled === true;
  let model = getInitialModel(settings);

  new Setting(container).setName('Use Codex on this device').setHeading();
  container.createEl('p', {
    text: 'This device uses the Mac Codex daemon. Choose a model discovered by Codex on the Mac, or enter a model ID your Codex CLI supports.',
  });

  const modelSetting = new Setting(container)
    .setName('Codex model ID')
    .setDesc(discoveredModels.length
      ? `Cached Mac models: ${discoveredModels.map(entry => entry.model).filter(Boolean).join(', ')}`
      : 'No Mac model catalog is cached in this vault yet.');
  let enableToggle: ToggleComponent | null = null;
  modelSetting.addText(text => {
    text
      .setPlaceholder(discoveredModels[0]?.model ?? 'Model ID from Codex')
      .setValue(model)
      .onChange(value => {
        model = value;
      });
    text.inputEl.setAttr('aria-label', 'Codex model ID');
  });
  modelSetting.addButton(button => {
    button.setButtonText('Save model').onClick(() => {
      void plugin.mutateSettings(current => {
        configureMobileCodex(current, model);
      }).then(() => {
        enableToggle?.setValue(true);
        plugin.getAllViews().forEach(view => view.refreshModelSelector());
        new Notice('Codex model saved.');
      }).catch(error => {
        new Notice(error instanceof Error ? error.message : 'Could not save Codex settings.');
      });
    });
  });

  new Setting(container)
    .setName('Enable Codex')
    .setDesc('Uses normal permission checks and workspace-write access.')
    .addToggle(toggle => {
      enableToggle = toggle;
      toggle.setValue(codexEnabled).onChange(async enabled => {
        if (enabled) {
          if (!model.trim()) {
            toggle.setValue(false);
            new Notice('Enter a Codex model ID or choose a model discovered by Codex.');
            return;
          }
        }
        try {
          await plugin.mutateSettings(current => {
            if (enabled) {
              configureMobileCodex(current, model);
            } else {
              const codexConfig = getCodexConfig(current);
              current.providerConfigs = {
                ...current.providerConfigs,
                codex: { ...codexConfig, enabled: false },
              };
              ProviderSettingsCoordinator.normalizeProviderSelection(current);
              ProviderSettingsCoordinator.projectProviderState(
                current,
                ProviderRegistry.resolveSettingsProviderId(current),
              );
            }
          });
          plugin.getAllViews().forEach(view => view.refreshModelSelector());
        } catch (error) {
          toggle.setValue(codexEnabled);
          new Notice(error instanceof Error ? error.message : 'Could not save Codex settings.');
        }
      });
    });
}
