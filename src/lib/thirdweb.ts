import { createThirdwebClient } from 'thirdweb'
import { base } from 'thirdweb/chains'

/** Public thirdweb client ID (the Doggy Diamondz DEX project). Safe in the browser. */
export const thirdwebClient = createThirdwebClient({ clientId: import.meta.env.VITE_THIRDWEB_CLIENT_ID })

/** Sign-in messages and smart-wallet signature checks run on Base. */
export const authChain = base
