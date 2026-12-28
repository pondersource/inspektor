export default function connect(storage) {
  const client = storage.atomicInspector;
  storage.setProperties({
    atomic: true,
    client,
    connecting: false,
    connected: true,
    userAddress: client.rootName,
  });
}
