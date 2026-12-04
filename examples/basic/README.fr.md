[English](./README.md) | **Français**

# Exemple notify de base

```ts
import {MemoryNotifyAdapter, createNotifyKernel} from "@raiton/notify"

const kernel = await createNotifyKernel({}, {
  adapter: new MemoryNotifyAdapter(),
  inboundSecret: process.env.INBOUND_WEBHOOK_SECRET,
})

await kernel.templates.create({
  name: "welcome",
  category: "transactional",
  channels: ["email", "in-app"],
  subject: "Bienvenue {{name}}",
  body: "Bonjour {{name}}, votre compte est prêt.",
})

const result = await kernel.notifications.send({
  userId: "user-1",
  recipient: "ada@example.com",
  category: "transactional",
  template: "welcome",
  data: {name: "Ada"},
})

console.log(result.status, result.deliveries.map(delivery => delivery.channel))
```
