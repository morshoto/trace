import { Socket } from "node:net";
import { Socket as Datagram } from "node:dgram";
function blocked() {
  process.exit(91);
}
globalThis.fetch = blocked;
Socket.prototype.connect = blocked;
Datagram.prototype.send = blocked;
