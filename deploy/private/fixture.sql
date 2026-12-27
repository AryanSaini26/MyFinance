INSERT INTO users(id,email,password_hash)
VALUES ('10000000-0000-0000-0000-000000000001','private-sandbox@example.test','disabled')
ON CONFLICT (id) DO NOTHING;
INSERT INTO accounts(id,user_id,name,type,currency)
VALUES ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Synthetic cash','manual','CAD')
ON CONFLICT (id) DO NOTHING;
INSERT INTO transactions(user_id,account_id,source,description,date,amount,currency,import_key)
SELECT '10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',
 'manual','Fictional movement',d::date,v,'CAD','example-'||d
FROM (VALUES ('2027-05-02',200),('2027-05-05',-50),('2027-05-07',-25)) AS f(d,v)
ON CONFLICT (user_id,import_key) DO NOTHING;
