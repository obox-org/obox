import type { SearchProviderContribution } from '../../core/types';
import { Disposable } from '../primitives/Disposable';
import { EventEmitter } from '../primitives/EventEmitter';
import type { OboxSearchAPI } from '../types';

export function createSearchNamespace() {
  const providers = new Map<string, SearchProviderContribution>();
  const emitter = new EventEmitter<void>();

  const search: OboxSearchAPI = {
    registerSearchProvider(provider: SearchProviderContribution) {
      if (!provider || !provider.id || !provider.searchCommand) {
        return new Disposable(() => {});
      }
      providers.set(provider.id, { ...provider });
      emitter.fire();
      return new Disposable(() => {
        if (providers.delete(provider.id)) {
          emitter.fire();
        }
      });
    },
    getProviders() {
      return Array.from(providers.values()).sort(
        (a, b) => (b.priority ?? 0) - (a.priority ?? 0),
      );
    },
    onDidChangeProviders: emitter.event,
  };

  return { search };
}
