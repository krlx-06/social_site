
const mysql = require('mysql2');

const db = mysql.createConnection({
    host: 'mysqlstudenti.litv.sssvt.cz',
    user: 'rihakarel',      
    password: '123456',       
    database: '4a2_rihakarel_db1'    
});

db.connect((err) => {
    if (err) {
        console.error('Chyba připojení k DB:', err);
    } else {
        console.log('Připojeno k MySQL!');
    }
});

module.exports = db;