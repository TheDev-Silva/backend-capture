// Este é um exemplo de código Node.js usando o Express.
// Ele demonstra a configuração do SDK do Mercado Pago e a criação de uma preferência de pagamento.
// Use 'npm install express mercadopago' para instalar as dependências.

const express = require('express');
const mercadopago = require('mercadopago');

const app = express();
app.use(express.json()); // Habilita o uso de JSON no corpo das requisições

const port = 3333;

// 1. Configurar o SDK do Mercado Pago
// Substitua 'YOUR_ACCESS_TOKEN' pelo seu token de acesso.
// O erro 'invalid_token' geralmente acontece aqui, se o token estiver incorreto.
mercadopago.configure({
    access_token: process.env.MERCADOPAGO_ACCESS_TOKEN,
    
});

// Mensagem de log para confirmar que a configuração foi feita.
// Isso não significa que o token seja válido, apenas que a função foi executada.
console.log('SDK do Mercado Pago configurado com sucesso.');

// 2. Rota para criar a preferência de pagamento
// Esta rota simula a criação da preferência com um produto de exemplo.
app.post('/create_preference', async (req, res) => {
    // 3. Estrutura da preferência de pagamento
    const preference = {
        items: [
            {
                title: 'Produto de Teste',
                quantity: 1,
                unit_price: 100, // Preço em reais
                currency_id: 'BRL',
            },
        ],
        back_urls: {
            success: 'http://localhost:3333/success', // URL de sucesso após o pagamento
            failure: 'http://localhost:3333/failure', // URL de falha
            pending: 'http://localhost:3333/pending', // URL pendente
        },
        auto_return: 'approved',
    };

    try {
        // 4. Criação da preferência na API do Mercado Pago
        // É neste ponto que a API é chamada e o 'access_token' é validado.
        const response = await mercadopago.preferences.create(preference);
        
        // Se a chamada for bem-sucedida, a resposta conterá os URLs para o checkout
        res.status(200).json({
            preferenceId: response.body.id,
            initPoint: response.body.init_point
        });

    } catch (error) {
        // 5. Tratamento de erro detalhado
        console.error('Erro ao criar a preferência de pagamento:');
        
        // Imprime o erro completo para ajudar na depuração
        if (error.response && error.response.data) {
            console.error(error.response.data);
            res.status(error.response.status).json({
                error: error.response.data
            });
        } else {
            console.error(error.message);
            res.status(500).json({
                error: 'Ocorreu um erro interno. Verifique o console do servidor.'
            });
        }
    }
});

// Rota de sucesso
app.get('/success', (req, res) => {
    res.send('Pagamento realizado com sucesso!');
});

// Rota de falha
app.get('/failure', (req, res) => {
    res.send('O pagamento falhou.');
});

// Rota pendente
app.get('/pending', (req, res) => {
    res.send('O pagamento está pendente.');
});

// Iniciar o servidor
app.listen(port, () => {
    console.log(`Server listening at http://127.0.0.1:${port}`);
});
