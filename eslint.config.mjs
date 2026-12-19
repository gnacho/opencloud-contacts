import openCloudConfig from '@opencloud-eu/eslint-config'

// The module-federation temp directory and the build output are generated, so
// they are not ours to lint: without this, `eslint .` reports dozens of errors
// in code nobody wrote and `--fix` happily rewrites it.
export default [{ ignores: ['dist/', '.__mf__temp/'] }, ...openCloudConfig]
