import { MercadoPagoConfig } from "mercadopago";

// Inicializa a configuração do Mercado Pago com seu access_token
export const clientMP = new MercadoPagoConfig({
    // Utilize a variável de ambiente para a sua credencial
    accessToken: process.env.MERCADOPAGO_ACCESS_TOKEN as string,
});

console.log("SDK do Mercado Pago configurado com sucesso.");