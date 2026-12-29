-- Wake the listener once per committed transaction. Public visibility stays in the query API.
CREATE FUNCTION notify_public_data_commit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_notify('public_data_commit', '');
    RETURN NULL;
END;
$$;

CREATE TRIGGER notify_public_data_commit AFTER UPDATE ON public_data_generation
    FOR EACH ROW EXECUTE FUNCTION notify_public_data_commit();
