/**
 * @file src/components/Version.tsx
 * @description Dynamic version display component. Reads the current app version from
 * `package.json` via the build-time `__APP_VERSION__` constant instead of hardcoding it.
 */
import React from 'react';
import { getAppVersion } from '../utils/appVersion';

export { getAppVersion };

export interface VersionProps {
  className?: string;
  style?: React.CSSProperties;
  /** Prefix shown before the version number. Defaults to "v". Pass "" to hide it. */
  prefix?: string;
  /** Optional explicit version override (falls back to the dynamic app version). */
  version?: string;
}

export const Version: React.FC<VersionProps> = ({
  className,
  style,
  prefix = 'v',
  version,
}) => {
  const resolved = (version ?? getAppVersion()).replace(/^v/i, '');
  return (
    <span className={className} style={style} data-app-version={resolved}>
      {prefix}
      {resolved}
    </span>
  );
};

Version.displayName = 'Version';

export default Version;
