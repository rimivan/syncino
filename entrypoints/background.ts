import {
  createChromePeerBridge,
  createFirefoxPeerBridge,
} from '@/lib/background-peer-bridge';
import { BackgroundController } from '@/lib/background-controller';

export default defineBackground(() => {
  let controller: BackgroundController | null = null;

  const ensureController = () => {
    if (controller) return controller;

    controller = import.meta.env.FIREFOX
      ? new BackgroundController(
          createFirefoxPeerBridge({
            onStatus: async (payload) => {
              await ensureController().handlePeerStatus(payload);
            },
            onRemoteSnapshot: async (snapshot) => {
              await ensureController().handleRemoteSnapshot(snapshot);
            },
          }),
        )
      : new BackgroundController(createChromePeerBridge());

    controller.register();

    return controller;
  };

  const backgroundController = ensureController();
  void backgroundController.init();
});
