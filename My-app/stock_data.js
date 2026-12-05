const axios = require('axios');

async function get_stock_data(symbol) {
    try {
        if (!symbol) {
            throw new Error("Symbol is required");
        }

        // Check for stock symbol
        const stockRegex = /^[A-Z]{1,5}$/;
        if (stockRegex.test(symbol)) {
            const response = await axios.get(`https://api.example.com/stocks/${symbol}`);
            return response.data;
        }

        // Check for forex symbol
        const forexRegex = /^[A-Z]{3}\/[A-Z]{3}$/;
        if (forexRegex.test(symbol)) {
            const response = await axios.get(`https://api.example.com/forex/${symbol}`);
            return response.data;
        }

        // Check for crypto symbol
        const cryptoRegex = /^[A-Z]{1,5}$/;
        if (cryptoRegex.test(symbol)) {
            const response = await axios.get(`https://api.example.com/crypto/${symbol}`);
            return response.data;
        }

        throw new Error("Could not find ticker symbol");
    } catch (error) {
        console.error(error);
        throw error;
    }
}

module.exports = { get_stock_data };
