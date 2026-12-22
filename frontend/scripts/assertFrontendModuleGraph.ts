import type { Plugin } from 'vite';
import type { FrontendApplication } from './productionBuildConfig';

/** Neither app may contain code of the other; the admin also does without the map library. */
const FORBIDDEN: Record<FrontendApplication, string[]> = {
  public: ['/apps/admin/src/'],
  admin: ['/apps/public/src/', '/node_modules/leaflet'],
};

export function assertFrontendModuleGraph(app: FrontendApplication): Plugin {
  return {
    name: `assert-${app}-frontend-module-graph`,
    generateBundle() {
      const modules = [...this.getModuleIds()].map((id) => id.replace(/\\/g, '/'));
      const unexpected = modules.filter((id) => FORBIDDEN[app].some((fragment) => id.includes(fragment)));
      if (!modules.some((id) => id.includes(`/apps/${app}/src/`)))
        this.error(`The ${app} build does not contain its own source.`);
      if (unexpected.length > 0)
        this.error(`The ${app} build contains code of the other app:\n${unexpected.join('\n')}`);
    },
  };
}
