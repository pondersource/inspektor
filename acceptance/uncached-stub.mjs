// Inspektor turns off the cache of rs.js and then sends its requests to the storage itself.
// The stand-in always has a cache, so this gives it a `remote` that takes those requests.
import Stub from './rs-stub/index.mjs';

const notConnected = path => new Error('not connected (path: ' + path + ')');

export default class RemoteStorage extends Stub {
  constructor(config) {
    super(config);

    const read = async path => {
      await this.startSync();
      if (!this.connected || !this.remote.online) throw notConnected(path);
      return this.get(path);
    };
    const write = async (path, { ifMatch, ifNoneMatch } = {}, save) => {
      const { statusCode, revision } = await read(path);
      if (ifMatch && ifMatch !== revision || ifNoneMatch && statusCode === 200) return { statusCode: 412 };
      await save();
      return { statusCode: 200, revision: (await read(path)).revision };
    };
    Object.assign(this.remote, {
      get: async (path, { ifNoneMatch } = {}) => {
        const response = await read(path);
        return ifNoneMatch && ifNoneMatch === response.revision ? { statusCode: 304 } : response;
      },
      put: (path, body, contentType, options) => write(path, options, () => this.put(path, body, contentType)),
      delete: (path, options) => write(path, options, () => super.delete(path)),
    });
  }
}
